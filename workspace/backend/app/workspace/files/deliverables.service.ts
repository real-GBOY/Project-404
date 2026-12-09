import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { Clock } from "@core/kernel/clock.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { Notifier } from "../shared/notifier.js";
import { camel, can, namesFor } from "../shared/support.js";
import { clientUsersOf, managersOf, managesProject, visibleProject } from "../shared/access.js";

type Decision = "comment" | "approved" | "changes_requested";

/**
 * Deliverables: the official work AURIC hands to a client (a final design, a video, a document, a website link).
 *
 * A deliverable starts as a draft that only AURIC sees. The project's manager (or an admin) adds versions (a file
 * from the project, or a link) and publishes it; from then on the client sees it, downloads it and answers on the
 * current version: a comment, an approval, or a request for changes (with a reason). A new version after a change
 * request becomes the current one. The client's latest answer on the current version is the deliverable's state.
 */
@Injectable()
export class DeliverablesService {
  constructor(
    private readonly notifier: Notifier,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(filter: { projectId?: string }) {
    return readInTenant(async () => {
      let q = workspaceDb()
        .selectFrom("workspace_deliverables as d")
        .innerJoin("workspace_projects as p", "p.id", "d.project_id")
        .select(["d.id", "d.project_id", "d.title", "d.description", "d.current_version", "d.published_at", "d.created_at", "d.updated_at", "p.name as project_name"]);
      if (filter.projectId) q = q.where("d.project_id", "=", filter.projectId);
      const rows = await q.orderBy("d.updated_at", "desc").limit(300).execute();
      if (!rows.length) return [];
      const feedback = await workspaceDb()
        .selectFrom("workspace_deliverable_feedback")
        .select(["deliverable_id", "version_no", "decision", "created_at"])
        .where("deliverable_id", "in", rows.map((r) => r.id))
        .orderBy("created_at", "desc")
        .execute();
      return rows.map((r) => ({ ...camel(r), state: this.state(r, feedback.filter((f) => f.deliverable_id === r.id)) }));
    });
  }

  async get(id: string, p: Principal) {
    return readInTenant(async () => {
      const d = await this.require(id);
      const [versions, feedback, canManage] = await Promise.all([
        workspaceDb()
          .selectFrom("workspace_deliverable_versions as v")
          .leftJoin("workspace_files as f", "f.id", "v.file_id")
          .select(["v.id", "v.version_no", "v.file_id", "v.link_url", "v.note", "v.created_by", "v.created_at", "f.name as file_name", "f.content_type", "f.byte_size"])
          .where("v.deliverable_id", "=", id)
          .orderBy("v.version_no", "desc")
          .execute(),
        workspaceDb().selectFrom("workspace_deliverable_feedback").selectAll().where("deliverable_id", "=", id).orderBy("created_at", "desc").execute(),
        can(p, "manage:deliverable") ? managesProject(p, d.project_id) : Promise.resolve(false),
      ]);
      const project = await visibleProject(d.project_id);
      const names = await namesFor([...versions.map((v) => v.created_by), ...feedback.map((f) => f.author_id), d.published_by]);
      return {
        ...camel(d),
        projectName: project.name,
        state: this.state(d, feedback),
        canManage,
        publishedByName: d.published_by ? (names.get(d.published_by)?.name ?? "AURIC") : null,
        versions: versions.map((v) => ({ ...camel(v), byteSize: v.byte_size != null ? Number(v.byte_size) : null, createdByName: names.get(v.created_by)?.name ?? "AURIC" })),
        feedback: feedback.map((f) => ({ ...camel(f), authorName: names.get(f.author_id)?.name ?? "Client" })),
      };
    });
  }

  async create(projectId: string, input: { title: string; description?: string }, p: Principal) {
    return this.uow.transaction(async () => {
      const project = await visibleProject(projectId);
      if (!(await managesProject(p, projectId))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can create deliverables.");
      const row = await workspaceDb()
        .insertInto("workspace_deliverables")
        .values({ id: workspaceId("wdl"), organization_id: project.organization_id, project_id: projectId, title: input.title, description: input.description ?? "", created_by: p.userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.deliverable.created", resourceType: "workspace_deliverable", resourceId: row.id, after: row });
      return camel(row);
    });
  }

  /** Add a version: a file already uploaded to this project, or a link (a website, a video host). */
  async addVersion(id: string, input: { fileId?: string; linkUrl?: string; note?: string }, p: Principal) {
    if (!input.fileId && !input.linkUrl) throw ValidationError("workspace.version_empty", "Attach a file or a link.");
    const r = await this.uow.transaction(async () => {
      const d = await this.require(id);
      if (!(await managesProject(p, d.project_id))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can add versions.");
      if (input.fileId) {
        const f = await workspaceDb().selectFrom("workspace_files").select(["id", "project_id", "visibility"]).where("id", "=", input.fileId).executeTakeFirst();
        if (!f || f.project_id !== d.project_id) throw NotFound("workspace.file_not_found", "File not found on this project.");
        // An internal file becomes a deliverable file: the client sees it once this deliverable is published.
        if (f.visibility === "internal") await workspaceDb().updateTable("workspace_files").set({ visibility: "deliverable" }).where("id", "=", f.id).execute();
      }
      const versionNo = d.current_version + 1;
      const v = await workspaceDb()
        .insertInto("workspace_deliverable_versions")
        .values({ id: workspaceId("wdv"), organization_id: d.organization_id, project_id: d.project_id, deliverable_id: id, version_no: versionNo, file_id: input.fileId ?? null, link_url: input.linkUrl ?? "", note: input.note ?? "", created_by: p.userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await workspaceDb().updateTable("workspace_deliverables").set({ current_version: versionNo }).where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.deliverable.version_added", resourceType: "workspace_deliverable", resourceId: id, after: { versionNo } });
      return { v, d };
    });
    // A new version of something the client already has: tell them.
    if (r.d.published_at) await this.notifyClients(r.d, `New version of "${r.d.title}"`, `Version ${r.v.version_no} is ready for your review.`, p.userId);
    return camel(r.v);
  }

  /** Publish to the client (the project's manager or an admin; needs at least one version). */
  async publish(id: string, p: Principal) {
    const d = await this.uow.transaction(async () => {
      const d = await this.require(id);
      if (!(await managesProject(p, d.project_id))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can publish deliverables.");
      if (d.published_at) throw Conflict("workspace.already_published", "This deliverable is already published.");
      if (d.current_version === 0) throw ValidationError("workspace.no_version", "Add a version before publishing.");
      const after = await workspaceDb().updateTable("workspace_deliverables").set({ published_at: this.clock.now(), published_by: p.userId }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.deliverable.published", resourceType: "workspace_deliverable", resourceId: id, after: { versionNo: d.current_version } });
      return after;
    });
    await this.notifyClients(d, "New deliverable", `"${d.title}" is ready for your review.`, p.userId);
    return camel(d);
  }

  /** The client answers on the current version of a published deliverable. */
  async feedback(id: string, input: { decision: Decision; body?: string }, p: Principal) {
    const body = (input.body ?? "").trim();
    if (input.decision === "changes_requested" && !body) throw ValidationError("workspace.changes_reason", "Tell AURIC what should change.");
    if (input.decision === "comment" && !body) throw ValidationError("workspace.comment_empty", "Write a comment.");
    const r = await this.uow.transaction(async () => {
      // Row-level security: a client reaches only published deliverables of their own company.
      const d = await this.require(id);
      if (!d.published_at) throw NotFound("workspace.deliverable_not_found", "Deliverable not found.");
      const f = await workspaceDb()
        .insertInto("workspace_deliverable_feedback")
        .values({ id: workspaceId("wdf"), organization_id: d.organization_id, project_id: d.project_id, deliverable_id: id, version_no: d.current_version, author_id: p.userId, decision: input.decision, body })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.deliverable.feedback", resourceType: "workspace_deliverable", resourceId: id, after: { decision: input.decision, versionNo: d.current_version } });
      return { f, d };
    });
    const label = input.decision === "approved" ? "approved" : input.decision === "changes_requested" ? "asked for changes to" : "commented on";
    await this.notifier.notify(await managersOf(r.d.project_id), { type: "workspace.deliverable.feedback", title: "Client feedback", body: `The client ${label} "${r.d.title}"${body ? `: ${body.slice(0, 140)}` : "."}`, link: `#/deliverables/${id}` }, p.userId);
    return camel(r.f);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** draft | awaiting_feedback | approved | changes_requested — from the client's latest decision on the current version. */
  private state(d: { published_at: Date | string | null; current_version: number }, feedback: { version_no: number; decision: Decision }[]) {
    if (!d.published_at) return "draft";
    const decided = feedback.find((f) => f.version_no === d.current_version && f.decision !== "comment");
    return decided ? decided.decision : "awaiting_feedback";
  }

  private async require(id: string) {
    const d = await workspaceDb().selectFrom("workspace_deliverables").selectAll().where("id", "=", id).executeTakeFirst();
    if (!d) throw NotFound("workspace.deliverable_not_found", "Deliverable not found.");
    return d;
  }

  private async notifyClients(d: { id: string; organization_id: string }, title: string, body: string, actorId: string) {
    await this.notifier.notify(await clientUsersOf(d.organization_id), { type: "workspace.deliverable.published", title, body, link: `#/deliverables/${d.id}` }, actorId);
  }
}
