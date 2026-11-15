import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, NotFound } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, camelAll, currentOrg, recordActivity } from "../shared/support.js";
import type { AddVersionBody, CreateDeliverableBody } from "../validation/schemas.js";
import { DirectoryService } from "../projects/directory.service.js";
import { SunService } from "../projects/sun.service.js";

/**
 * Deliverables and their versions. A deliverable is a draft (invisible to the client) until AURIC publishes
 * it; the client then approves it or asks for changes, and each decision is recorded against a specific
 * version. Asking for changes opens a tracked revision request so nothing is lost in a comment thread.
 */
@Injectable()
export class DeliverablesService {
  constructor(
    private readonly directory: DirectoryService,
    private readonly sun: SunService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  list(filter: { projectId?: string; status?: string }) {
    return readInTenant(async () => {
      let q = workspaceDb().selectFrom("workspace_deliverables").selectAll().orderBy("created_at", "desc");
      if (filter.projectId) q = q.where("project_id", "=", filter.projectId);
      if (filter.status) q = q.where("status", "=", filter.status as "draft");
      return camelAll(await q.execute());
    });
  }

  async get(id: string) {
    return readInTenant(async () => {
      const d = await workspaceDb().selectFrom("workspace_deliverables").selectAll().where("id", "=", id).executeTakeFirst();
      if (!d) throw NotFound("workspace.deliverable_not_found", "Deliverable not found.");
      const [versions, decisions] = await Promise.all([
        workspaceDb().selectFrom("workspace_deliverable_versions").selectAll().where("deliverable_id", "=", id).orderBy("version").execute(),
        workspaceDb().selectFrom("workspace_deliverable_decisions").selectAll().where("deliverable_id", "=", id).orderBy("created_at").execute(),
      ]);
      return { ...camel(d), versions: camelAll(versions), decisions: camelAll(decisions) };
    });
  }

  async create(body: CreateDeliverableBody, actorId: string) {
    const org = currentOrg();
    const created = await this.uow.transaction(async () => {
      const project = await workspaceDb().selectFrom("workspace_projects").select("id").where("id", "=", body.projectId).executeTakeFirst();
      if (!project) throw NotFound("workspace.project_not_found", "Project not found.");
      const d = await workspaceDb()
        .insertInto("workspace_deliverables")
        .values({ id: workspaceId("wdl"), organization_id: org, project_id: body.projectId, title: body.title, kind: body.kind, created_by: actorId })
        .returningAll()
        .executeTakeFirstOrThrow();
      if (body.firstVersion) await this.insertVersion(d.id, 1, body.firstVersion, actorId);
      await this.audit.record({ actorId, action: "workspace.deliverable.created", resourceType: "workspace_deliverable", resourceId: d.id, after: d });
      return d;
    });
    return this.get(created.id);
  }

  async addVersion(id: string, body: AddVersionBody, actorId: string) {
    const org = currentOrg();
    const d = await this.uow.transaction(async () => {
      const before = await this.require(id);
      const next = before.current_version + 1;
      await this.insertVersion(id, next, body, actorId);
      // A published deliverable that gets a new version needs a fresh review.
      const status = before.published_at ? ("awaiting" as const) : before.status;
      const after = await workspaceDb().updateTable("workspace_deliverables").set({ current_version: next, status }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      if (before.published_at) await recordActivity({ projectId: after.project_id, actorId, kind: "deliverable_version", text: `New version (v${next}) of "${after.title}" is ready for review.` });
      await this.audit.record({ actorId, action: "workspace.deliverable.version_added", resourceType: "workspace_deliverable", resourceId: id, after: { version: next } });
      return after;
    });
    await this.directory.refresh(org, d.project_id);
    return this.get(id);
  }

  async publish(id: string, actorId: string) {
    const org = currentOrg();
    const d = await this.uow.transaction(async () => {
      const before = await this.require(id);
      if (before.published_at) throw Conflict("workspace.already_published", "This deliverable is already published.");
      if (before.current_version < 1) throw Conflict("workspace.no_version", "Add a version before publishing.");
      const after = await workspaceDb()
        .updateTable("workspace_deliverables")
        .set({ status: "awaiting", published_at: new Date(), published_by: actorId })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await recordActivity({ projectId: after.project_id, actorId, kind: "deliverable_published", text: `"${after.title}" is ready for your review.` });
      await this.audit.record({ actorId, action: "workspace.deliverable.published", resourceType: "workspace_deliverable", resourceId: id, before, after });
      return after;
    });
    await this.directory.refresh(org, d.project_id);
    return this.get(id);
  }

  /** The client's recorded decision on the current version. */
  async decide(id: string, decision: "approved" | "changes_requested", comment: string, actorId: string) {
    const org = currentOrg();
    const d = await this.uow.transaction(async () => {
      const before = await this.require(id);
      if (before.status !== "awaiting") throw Conflict("workspace.not_awaiting", "This deliverable is not waiting for a decision.");

      let requestId: string | null = null;
      if (decision === "changes_requested") {
        requestId = workspaceId("wrq");
        // In-scope by definition (the client is reviewing agreed work), so no approval gate.
        await workspaceDb()
          .insertInto("workspace_requests")
          .values({
            id: requestId,
            organization_id: org,
            project_id: before.project_id,
            type: "revision",
            title: `Changes requested: ${before.title} (v${before.current_version})`,
            details: comment,
            requested_by: actorId,
            scope_impact: "none",
            approval_state: "not_required",
            deliverable_id: id,
          })
          .execute();
        await workspaceDb()
          .insertInto("workspace_request_events")
          .values({ id: workspaceId("wre"), organization_id: org, request_id: requestId, actor_id: actorId, event_type: "submitted", from_status: null, to_status: "submitted", note: "Opened from a deliverable review." })
          .execute();
      }
      await workspaceDb()
        .insertInto("workspace_deliverable_decisions")
        .values({ id: workspaceId("wdd"), organization_id: org, deliverable_id: id, version: before.current_version, decision, comment, decided_by: actorId, request_id: requestId })
        .execute();
      const after = await workspaceDb()
        .updateTable("workspace_deliverables")
        .set({ status: decision === "approved" ? "approved" : "changes" })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await recordActivity({
        projectId: after.project_id,
        actorId,
        kind: decision === "approved" ? "deliverable_approved" : "deliverable_changes",
        text: decision === "approved" ? `"${after.title}" (v${after.current_version}) was approved.` : `Changes were requested on "${after.title}" (v${after.current_version}).`,
      });
      if (decision === "approved") {
        const rays = await workspaceDb()
          .selectFrom("workspace_milestones")
          .select(["ray", "title"])
          .where("deliverable_id", "=", id)
          .where("ray", "is not", null)
          .execute();
        await this.sun.announce(after.project_id, actorId, rays.map((r) => ({ ray: Number(r.ray), title: r.title })));
      }
      await this.audit.record({ actorId, action: `workspace.deliverable.${decision}`, resourceType: "workspace_deliverable", resourceId: id, before, after, metadata: { version: before.current_version, requestId } });
      return after;
    });
    await this.directory.refresh(org, d.project_id);
    return this.get(id);
  }

  private async require(id: string) {
    const d = await workspaceDb().selectFrom("workspace_deliverables").selectAll().where("id", "=", id).executeTakeFirst();
    if (!d) throw NotFound("workspace.deliverable_not_found", "Deliverable not found.");
    return d;
  }

  private async insertVersion(deliverableId: string, version: number, asset: AddVersionBody, actorId: string) {
    await workspaceDb()
      .insertInto("workspace_deliverable_versions")
      .values({
        id: workspaceId("wdv"),
        organization_id: currentOrg(),
        deliverable_id: deliverableId,
        version,
        file_id: asset.fileId ?? null,
        external_url: asset.externalUrl ?? null,
        note: asset.note,
        created_by: actorId,
      })
      .execute();
    await workspaceDb().updateTable("workspace_deliverables").set({ current_version: version }).where("id", "=", deliverableId).execute();
  }
}
