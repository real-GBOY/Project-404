import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { Notifier } from "../shared/notifier.js";
import { camel, currentOrg, namesFor } from "../shared/support.js";
import { adminsOf, isAdmin, managesProject, teamOf, visibleProject } from "../shared/access.js";
import { TasksService, type TaskPriority } from "../tasks/tasks.service.js";

type Kind = "new_service" | "project" | "revision";
type ReviewStatus = "under_review" | "approved" | "rejected";

/**
 * Client requests: a new service, something on a project, or a revision. A client submits one; the project's
 * manager (or an admin; for a new service, an admin) reviews it: under review, approved, rejected, or converted into
 * a task. Nothing turns into a task by itself: converting is always someone's decision.
 */
@Injectable()
export class RequestsService {
  constructor(
    private readonly tasks: TasksService,
    private readonly notifier: Notifier,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /** Clients: their company's requests. Admins: all. A project's team: requests on their projects. (Row-level security.) */
  async list(filter: { projectId?: string; status?: string }) {
    return readInTenant(async () => {
      let q = workspaceDb()
        .selectFrom("workspace_requests as r")
        .leftJoin("workspace_projects as p", "p.id", "r.project_id")
        .select(["r.id", "r.organization_id", "r.project_id", "r.deliverable_id", "r.kind", "r.title", "r.body", "r.status", "r.created_by", "r.reviewed_by", "r.review_note", "r.task_id", "r.created_at", "r.updated_at", "p.name as project_name"]);
      if (filter.projectId) q = q.where("r.project_id", "=", filter.projectId);
      if (filter.status) q = q.where("r.status", "=", filter.status as never);
      const rows = await q.orderBy("r.created_at", "desc").limit(300).execute();
      const names = await namesFor(rows.flatMap((r) => [r.created_by, r.reviewed_by]));
      // Attachments, read under the same row-level security (a file the caller may not see is not listed).
      const files = rows.length
        ? await workspaceDb()
            .selectFrom("workspace_files")
            .select(["id", "request_id", "name", "content_type", "byte_size", "uploaded_by", "created_at"])
            .where("request_id", "in", rows.map((r) => r.id))
            .orderBy("created_at", "asc")
            .execute()
        : [];
      return rows.map((r) => ({
        ...camel(r),
        createdByName: names.get(r.created_by)?.name ?? "Client",
        reviewedByName: r.reviewed_by ? (names.get(r.reviewed_by)?.name ?? "AURIC") : null,
        files: files.filter((f) => f.request_id === r.id).map((f) => ({ id: f.id, name: f.name, contentType: f.content_type, byteSize: Number(f.byte_size), createdAt: f.created_at })),
      }));
    });
  }

  /** A client submits a request in their own company. */
  async create(input: { kind: Kind; title: string; body?: string; projectId?: string; deliverableId?: string }, p: Principal) {
    const r = await this.uow.transaction(async () => {
      let projectName: string | null = null;
      if (input.kind !== "new_service") {
        if (!input.projectId) throw NotFound("workspace.project_not_found", "Choose the project this request is about.");
        projectName = (await visibleProject(input.projectId)).name;
      }
      if (input.deliverableId) {
        const d = await workspaceDb().selectFrom("workspace_deliverables").select(["id", "project_id"]).where("id", "=", input.deliverableId).executeTakeFirst();
        if (!d || d.project_id !== input.projectId) throw NotFound("workspace.deliverable_not_found", "Deliverable not found on this project.");
      }
      const row = await workspaceDb()
        .insertInto("workspace_requests")
        .values({
          id: workspaceId("wrq"),
          organization_id: currentOrg(),
          project_id: input.kind === "new_service" ? (input.projectId ?? null) : input.projectId!,
          deliverable_id: input.deliverableId ?? null,
          kind: input.kind,
          title: input.title,
          body: input.body ?? "",
          created_by: p.userId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.request.submitted", resourceType: "workspace_request", resourceId: row.id, after: { kind: row.kind, projectId: row.project_id } });
      return { row, projectName };
    });
    // The people working on the project hear about it (its manager and team); a request with no project goes to admins.
    const to = r.row.project_id ? await teamOf(r.row.project_id) : [];
    await this.notifier.notify(to.length ? to : await adminsOf(), { type: "workspace.request.submitted", title: "New client request", body: `${r.row.title}${r.projectName ? ` (${r.projectName})` : ""}`, link: `#/requests/${r.row.id}` }, p.userId);
    return camel(r.row);
  }

  /** Mark a request under review, approved or rejected, with an optional note to the client. */
  async review(id: string, input: { status: ReviewStatus; note?: string }, p: Principal) {
    const row = await this.uow.transaction(async () => {
      const req = await this.requireReviewable(id, p);
      if (req.status === "converted") throw Conflict("workspace.request_converted", "This request was already converted into a task.");
      const after = await workspaceDb()
        .updateTable("workspace_requests")
        .set({ status: input.status, reviewed_by: p.userId, ...(input.note !== undefined ? { review_note: input.note } : {}) })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.request.reviewed", resourceType: "workspace_request", resourceId: id, before: { status: req.status }, after: { status: input.status } });
      return after;
    });
    const label = { under_review: "is under review", approved: "was approved", rejected: "was declined" }[input.status];
    await this.notifier.notify([row.created_by], { type: "workspace.request.reviewed", title: "Update on your request", body: `"${row.title}" ${label}.${input.note ? ` ${input.note}` : ""}`, link: `#/requests/${id}` }, p.userId);
    return camel(row);
  }

  /** Turn a project request into a task (the project's manager or an admin decides; never automatic). */
  async convert(id: string, input: { title?: string; assigneeId?: string | null; priority?: TaskPriority; dueOn?: string | null }, p: Principal) {
    const req = await readInTenant(() => this.requireReviewable(id, p));
    if (!req.project_id) throw Conflict("workspace.request_without_project", "Attach this request to a project before converting it into a task.");
    if (req.status === "converted" || req.status === "rejected") throw Conflict("workspace.request_closed", `This request is ${req.status}.`);
    const task = await this.tasks.create(req.project_id, { title: input.title ?? req.title, description: req.body, assigneeId: input.assigneeId ?? null, priority: input.priority, dueOn: input.dueOn ?? null }, p);
    const row = await this.uow.transaction(async () => {
      const after = await workspaceDb()
        .updateTable("workspace_requests")
        .set({ status: "converted", task_id: task.id as string, reviewed_by: p.userId })
        .where("id", "=", id)
        .where("status", "not in", ["converted", "rejected"])
        .returningAll()
        .executeTakeFirst();
      if (!after) throw Conflict("workspace.request_closed", "This request was closed meanwhile.");
      await this.audit.record({ actorId: p.userId, action: "workspace.request.converted", resourceType: "workspace_request", resourceId: id, after: { taskId: task.id } });
      return after;
    });
    await this.notifier.notify([row.created_by], { type: "workspace.request.reviewed", title: "Your request is being worked on", body: `"${row.title}" is now scheduled work.`, link: `#/requests/${id}` }, p.userId);
    return { ...camel(row), task };
  }

  private async requireReviewable(id: string, p: Principal) {
    const req = await workspaceDb().selectFrom("workspace_requests").selectAll().where("id", "=", id).executeTakeFirst();
    if (!req) throw NotFound("workspace.request_not_found", "Request not found.");
    const allowed = req.project_id ? await managesProject(p, req.project_id) : isAdmin(p);
    if (!allowed) throw Forbidden("workspace.cannot_review_request", req.project_id ? "Only this project's manager or an administrator can review this request." : "Only an administrator can review a new-service request.");
    return req;
  }
}
