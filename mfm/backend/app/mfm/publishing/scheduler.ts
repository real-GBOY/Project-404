import { Inject, Injectable } from "@nestjs/common";
import type { Clock } from "@core/kernel/clock.js";
import { unitOfWork } from "@core/kernel/db/db.js";
import { runAsSystem, withContext } from "@core/kernel/logging/context.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { CLOCK } from "@core/kernel/tokens.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { ArticlesService } from "@mfm/mfm/articles/application/articles-service.js";
import { PagesService } from "@mfm/mfm/pages/application/pages-service.js";

const log = moduleLogger("mfm-scheduler");

export interface SchedulerRun {
  organizations: number;
  articles: string[];
  pages: string[];
  failures: { organizationId: string; error: string }[];
}

/**
 * Publishes scheduled articles and pages whose time has come. On Cloudflare this is the Cron
 * Trigger handler (every minute); on Node it can be called by any timer. It holds no state between
 * runs, so it is safe to run on any isolate, any number of times:
 *  1. as `auric_system` (cross-tenant), find which organizations have something due;
 *  2. for each, switch into that tenant (RLS applies) and let the use cases publish, which claim
 *     rows with FOR UPDATE and re-check them, so overlapping runs never publish twice.
 * One organization failing never blocks the others.
 */
@Injectable()
export class PublishingScheduler {
  constructor(
    private readonly articles: ArticlesService,
    private readonly pages: PagesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async runDue(): Promise<SchedulerRun> {
    const now = this.clock.now();
    const orgs = await runAsSystem(() =>
      unitOfWork.transaction(async () => {
        const rows = await mfmDb()
          .selectFrom("mfm_articles")
          .select("organization_id")
          .where("status", "=", "scheduled")
          .where("scheduled_at", "<=", now)
          .where("deleted_at", "is", null)
          .union(
            mfmDb()
              .selectFrom("mfm_pages")
              .select("organization_id")
              .where("status", "=", "scheduled")
              .where("scheduled_at", "<=", now)
              .where("deleted_at", "is", null),
          )
          .execute();
        return [...new Set(rows.map((r) => r.organization_id))];
      }),
    );

    const run: SchedulerRun = { organizations: orgs.length, articles: [], pages: [], failures: [] };
    for (const organizationId of orgs) {
      try {
        await withContext({ organizationId, system: false }, async () => {
          run.articles.push(...(await this.articles.publishDueInTenant(now)));
          run.pages.push(...(await this.pages.publishDueInTenant(now)));
        });
      } catch (err) {
        run.failures.push({ organizationId, error: err instanceof Error ? err.message : String(err) });
        log.error({ organizationId, err }, "scheduled publishing failed for an organization");
      }
    }
    if (run.articles.length || run.pages.length || run.failures.length) {
      log.info({ ...run, at: now.toISOString() }, "scheduled publishing run");
    }
    return run;
  }
}

