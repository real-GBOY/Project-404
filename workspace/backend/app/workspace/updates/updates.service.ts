import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, NotFound } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, camelAll, currentOrg, recordActivity } from "../shared/support.js";

/** Client-facing project updates: written as drafts by the team, visible to the client only once published. */
@Injectable()
export class UpdatesService {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  list(projectId?: string) {
    return readInTenant(async () => {
      let q = workspaceDb().selectFrom("workspace_updates").selectAll().orderBy("created_at", "desc");
      if (projectId) q = q.where("project_id", "=", projectId);
      return camelAll(await q.execute());
    });
  }

  async create(body: { projectId: string; title: string; body: string }, actorId: string) {
    return this.uow.transaction(async () => {
      const project = await workspaceDb().selectFrom("workspace_projects").select("id").where("id", "=", body.projectId).executeTakeFirst();
      if (!project) throw NotFound("workspace.project_not_found", "Project not found.");
      const u = await workspaceDb()
        .insertInto("workspace_updates")
        .values({ id: workspaceId("wup"), organization_id: currentOrg(), project_id: body.projectId, title: body.title, body: body.body, author_id: actorId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.update.drafted", resourceType: "workspace_update", resourceId: u.id, after: u });
      return camel(u);
    });
  }

  async edit(id: string, patch: { title?: string; body?: string }, actorId: string) {
    return this.uow.transaction(async () => {
      const before = await this.require(id);
      if (before.published_at) throw Conflict("workspace.update_published", "A published update can no longer be edited.");
      const after = await workspaceDb()
        .updateTable("workspace_updates")
        .set({ ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.body !== undefined ? { body: patch.body } : {}) })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.update.edited", resourceType: "workspace_update", resourceId: id, before, after });
      return camel(after);
    });
  }

  /** Publishing is the explicit act that makes an update visible to the client; it is attributed. */
  async publish(id: string, actorId: string) {
    return this.uow.transaction(async () => {
      const before = await this.require(id);
      if (before.published_at) throw Conflict("workspace.already_published", "This update is already published.");
      const after = await workspaceDb()
        .updateTable("workspace_updates")
        .set({ published_at: new Date(), published_by: actorId })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await recordActivity({ projectId: after.project_id, actorId, kind: "update_published", text: `Project update: ${after.title}.` });
      await this.audit.record({ actorId, action: "workspace.update.published", resourceType: "workspace_update", resourceId: id, before, after });
      return camel(after);
    });
  }

  private async require(id: string) {
    const u = await workspaceDb().selectFrom("workspace_updates").selectAll().where("id", "=", id).executeTakeFirst();
    if (!u) throw NotFound("workspace.update_not_found", "Update not found.");
    return u;
  }
}
