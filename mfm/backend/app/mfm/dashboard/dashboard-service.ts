import { Inject, Injectable } from "@nestjs/common";
import type { IAuditLogger } from "@core/contracts/index.js";
import { currentExecutor, readInTenant, type UnitOfWork } from "@core/kernel/db/db.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { z } from "zod";
import { absoluteUrl, localeSchema } from "@mfm/mfm/shared/schemas.js";

export const settingsSchema = z
  .object({
    defaultLocale: localeSchema.optional(),
    siteUrl: absoluteUrl.nullish(),
  })
  .strict();
export type SettingsBody = z.infer<typeof settingsSchema>;

export const activityQuery = z
  .object({
    resourceType: z.enum(["mfm_article", "mfm_page", "mfm_media", "mfm_category", "mfm_tag", "mfm_settings"]).optional(),
    resourceId: z.string().max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();
export type ActivityQuery = z.infer<typeof activityQuery>;

/**
 * The overview screen, activity log and workspace settings. Every number comes from MFM's own
 * tables or Core's audit log. There is no traffic analytics provider connected yet, so the
 * overview says so explicitly instead of showing invented figures.
 */
@Injectable()
export class DashboardService {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  overview() {
    return readInTenant(async () => {
      const byStatus = await mfmDb()
        .selectFrom("mfm_articles")
        .select(["status", (eb) => eb.fn.countAll<string>().as("n")])
        .where("deleted_at", "is", null)
        .groupBy("status")
        .execute();
      const live = await mfmDb()
        .selectFrom("mfm_articles")
        .select((eb) => eb.fn.countAll<string>().as("n"))
        .where("deleted_at", "is", null)
        .where("published_revision_id", "is not", null)
        .executeTakeFirstOrThrow();
      const count = (s: string) => Number(byStatus.find((r) => r.status === s)?.n ?? 0);

      const awaitingReview = await mfmDb()
        .selectFrom("mfm_articles as a")
        .select(["a.id", "a.internal_title as internalTitle", "a.author_id as authorId", "a.updated_at as updatedAt"])
        .select((eb) => eb.selectFrom("mfm_article_locales as l").select("l.title").whereRef("l.article_id", "=", "a.id").orderBy("l.locale", "desc").limit(1).as("title"))
        .where("a.status", "=", "in_review")
        .where("a.deleted_at", "is", null)
        .orderBy("a.updated_at")
        .limit(8)
        .execute();

      const upcomingArticles = await mfmDb()
        .selectFrom("mfm_articles as a")
        .select(["a.id", "a.internal_title as internalTitle", "a.scheduled_at as scheduledAt"])
        .where("a.status", "=", "scheduled")
        .where("a.deleted_at", "is", null)
        .orderBy("a.scheduled_at")
        .limit(8)
        .execute();
      const upcomingPages = await mfmDb()
        .selectFrom("mfm_pages")
        .select(["id", "internal_title as internalTitle", "scheduled_at as scheduledAt"])
        .where("status", "=", "scheduled")
        .where("deleted_at", "is", null)
        .orderBy("scheduled_at")
        .limit(8)
        .execute();

      const recentArticles = await mfmDb()
        .selectFrom("mfm_articles as a")
        .select(["a.id", "a.internal_title as internalTitle", "a.status", "a.updated_at as updatedAt"])
        .select((eb) => eb("a.published_revision_id", "is not", null).as("isLive"))
        .where("a.deleted_at", "is", null)
        .orderBy("a.updated_at", "desc")
        .limit(6)
        .execute();
      const recentPages = await mfmDb()
        .selectFrom("mfm_pages")
        .select(["id", "key", "internal_title as internalTitle", "status", "updated_at as updatedAt"])
        .where("deleted_at", "is", null)
        .orderBy("updated_at", "desc")
        .limit(6)
        .execute();

      return {
        articles: {
          live: Number(live.n),
          drafts: count("draft") + count("changes_requested"),
          awaitingReview: count("in_review"),
          approved: count("approved"),
          scheduled: count("scheduled"),
          archived: count("archived"),
        },
        awaitingReview,
        upcoming: [
          ...upcomingArticles.map((a) => ({ ...a, kind: "article" as const })),
          ...upcomingPages.map((p) => ({ ...p, kind: "page" as const })),
        ].sort((x, y) => +new Date(x.scheduledAt ?? 0) - +new Date(y.scheduledAt ?? 0)),
        recentArticles,
        recentPages,
        activity: await this.activityRows({ limit: 12 }),
        analytics: { connected: false, note: "No analytics provider is connected yet. Content counts above come from the workspace itself." },
      };
    });
  }

  activity(q: ActivityQuery) {
    return readInTenant(() => this.activityRows(q));
  }

  private async activityRows(q: { resourceType?: string; resourceId?: string; limit: number }) {
    let query = currentExecutor()
      .selectFrom("audit_logs")
      .select(["id", "actor_id as actorId", "actor_type as actorType", "action", "resource_type as resourceType", "resource_id as resourceId", "metadata", "created_at as at"])
      .where("resource_type", "like", "mfm\\_%")
      .orderBy("created_at", "desc")
      .limit(q.limit);
    if (q.resourceType) query = query.where("resource_type", "=", q.resourceType);
    if (q.resourceId) query = query.where("resource_id", "=", q.resourceId);
    return query.execute();
  }

  settings() {
    return readInTenant(async () => {
      const row = await mfmDb().selectFrom("mfm_settings").selectAll().executeTakeFirst();
      return { defaultLocale: (row?.default_locale ?? "en") as "en" | "ar", siteUrl: row?.site_url ?? null, updatedAt: row?.updated_at ?? null };
    });
  }

  async updateSettings(body: SettingsBody, actorId: string) {
    await this.uow.transaction(async () => {
      const before = await mfmDb().selectFrom("mfm_settings").selectAll().executeTakeFirst();
      const values = {
        organization_id: requireOrganizationId(),
        default_locale: body.defaultLocale ?? before?.default_locale ?? "en",
        site_url: body.siteUrl !== undefined ? body.siteUrl : (before?.site_url ?? null),
        updated_by: actorId,
      };
      await mfmDb()
        .insertInto("mfm_settings")
        .values(values)
        .onConflict((oc) => oc.column("organization_id").doUpdateSet({ default_locale: values.default_locale, site_url: values.site_url, updated_by: actorId }))
        .execute();
      await this.audit.record({ actorId, action: "mfm.settings.updated", resourceType: "mfm_settings", resourceId: values.organization_id, before: before ?? null, after: body });
    });
    return this.settings();
  }
}
