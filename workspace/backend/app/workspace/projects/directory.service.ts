import { Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import type { Principal } from "@core/http/principal.js";
import { ClientScope } from "../shared/client-scope.service.js";
import { SunService } from "./sun.service.js";
import { camelAll } from "../shared/support.js";

const log = moduleLogger("workspace-directory");

/**
 * AURIC's cross-client project directory. Client data lives in each client's own organization, so the
 * directory is a denormalised summary kept in the AURIC organization. It is refreshed after a project
 * changes, in system context with explicit organization filters; a failure here never fails the change that
 * triggered it (the next change, or `refresh`, repairs it).
 */
@Injectable()
export class DirectoryService {
  constructor(
    private readonly scope: ClientScope,
    private readonly sun: SunService,
  ) {}

  /** The projects of the clients this staff member may see (all of them for administrators). */
  async list(p: Principal) {
    const visible = await this.scope.visible(p);
    const rows = await readInTenant(() =>
      workspaceDb().selectFrom("workspace_project_directory").selectAll().orderBy("client_name").orderBy("project_name").execute(),
    );
    return camelAll(rows.filter((r) => !visible || visible.has(r.client_organization_id)));
  }

  /** Recompute one project's directory row from the client organization's own data. */
  async refresh(clientOrganizationId: string, projectId: string): Promise<void> {
    try {
      await runAsSystem(async () => {
        const db = workspaceDb();
        const client = await db
          .selectFrom("workspace_clients")
          .select(["organization_id", "name"])
          .where("client_organization_id", "=", clientOrganizationId)
          .executeTakeFirst();
        if (!client) return;

        const project = await db
          .selectFrom("workspace_projects")
          .selectAll()
          .where("organization_id", "=", clientOrganizationId)
          .where("id", "=", projectId)
          .executeTakeFirst();
        if (!project) {
          await db
            .deleteFrom("workspace_project_directory")
            .where("client_organization_id", "=", clientOrganizationId)
            .where("project_id", "=", projectId)
            .execute();
          return;
        }

        const stats = await sql<{ done: string; total: string; open_requests: string; awaiting: string }>`
          select
            (select count(*) from workspace_tasks t where t.organization_id = ${clientOrganizationId} and t.project_id = ${projectId} and t.client_visible and t.completed_at is not null) as done,
            (select count(*) from workspace_tasks t where t.organization_id = ${clientOrganizationId} and t.project_id = ${projectId} and t.client_visible) as total,
            (select count(*) from workspace_requests r where r.organization_id = ${clientOrganizationId} and r.project_id = ${projectId} and r.status in ('submitted','in_review','awaiting_client','in_progress')) as open_requests,
            (select count(*) from workspace_deliverables d where d.organization_id = ${clientOrganizationId} and d.project_id = ${projectId} and d.status = 'awaiting') as awaiting`.execute(currentExecutor());
        const s = stats.rows[0]!;
        const total = Number(s.total);
        const progress = project.manual_progress_pct ?? (total === 0 ? 0 : Math.round((100 * Number(s.done)) / total));

        // System context: the full sun, including rays whose deliverables are still drafts (not lit either way).
        const sun = await this.sun.compute(projectId);
        const values = {
          mission_no: sun.missionNo,
          rays_lit: sun.raysLit,
          rays_total: sun.raysTotal,
          core_lit: sun.coreLit,
          sun_complete: sun.complete,
          client_name: client.name,
          project_name: project.name,
          status: project.status,
          progress_pct: progress,
          owner_user_id: project.owner_user_id,
          due_on: project.due_on,
          open_requests: Number(s.open_requests),
          awaiting_review: Number(s.awaiting),
        };
        await db
          .insertInto("workspace_project_directory")
          .values({
            id: workspaceId("wdr"),
            organization_id: client.organization_id,
            client_organization_id: clientOrganizationId,
            project_id: projectId,
            ...values,
          })
          .onConflict((oc) => oc.columns(["organization_id", "client_organization_id", "project_id"]).doUpdateSet(values))
          .execute();
      });
    } catch (err) {
      log.error({ err, clientOrganizationId, projectId }, "directory refresh failed");
    }
  }
}
