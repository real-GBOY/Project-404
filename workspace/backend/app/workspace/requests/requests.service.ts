import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, camelAll, currentOrg, recordActivity } from "../shared/support.js";
import type { CreateRequestBody } from "../validation/schemas.js";
import { DirectoryService } from "../projects/directory.service.js";

type Status = "submitted" | "in_review" | "awaiting_client" | "in_progress" | "done" | "declined" | "cancelled";

/** Allowed manual moves by staff. `declined`/`cancelled` are reached only through a decision or the requester. */
const TRANSITIONS: Record<Status, Status[]> = {
  submitted: ["in_review"],
  in_review: ["awaiting_client", "in_progress", "done"],
  awaiting_client: ["in_review", "in_progress"],
  in_progress: ["in_review", "awaiting_client", "done"],
  done: [],
  declined: [],
  cancelled: [],
};
const OPEN: Status[] = ["submitted", "in_review", "awaiting_client", "in_progress"];

/**
 * Client requests. A request has an explicit status and owner. Work that may change scope cannot become
 * committed (in progress / done) until an authorised AURIC member has approved it: the use case checks
 * first for a clear error, and a database CHECK enforces it regardless.
 */
@Injectable()
export class RequestsService {
  constructor(
    private readonly directory: DirectoryService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  list(filter: { projectId?: string; status?: Status }) {
    return readInTenant(async () => {
      let q = workspaceDb().selectFrom("workspace_requests").selectAll().orderBy("created_at", "desc");
      if (filter.projectId) q = q.where("project_id", "=", filter.projectId);
      if (filter.status) q = q.where("status", "=", filter.status);
      return camelAll(await q.execute());
    });
  }

  async get(id: string) {
    return readInTenant(async () => {
      const r = await workspaceDb().selectFrom("workspace_requests").selectAll().where("id", "=", id).executeTakeFirst();
      if (!r) throw NotFound("workspace.request_not_found", "Request not found.");
      const events = await workspaceDb().selectFrom("workspace_request_events").selectAll().where("request_id", "=", id).orderBy("created_at").execute();
      return { ...camel(r), events: camelAll(events) };
    });
  }

  async submit(body: CreateRequestBody, actorId: string) {
    const org = currentOrg();
    const created = await this.uow.transaction(async () => {
      const project = await workspaceDb().selectFrom("workspace_projects").select("id").where("id", "=", body.projectId).executeTakeFirst();
      if (!project) throw NotFound("workspace.project_not_found", "Project not found.");
      const r = await workspaceDb()
        .insertInto("workspace_requests")
        .values({
          id: workspaceId("wrq"),
          organization_id: org,
          project_id: body.projectId,
          type: body.type,
          title: body.title,
          details: body.details,
          priority: body.priority,
          preferred_on: body.preferredOn ? new Date(body.preferredOn) : null,
          requested_by: actorId,
          // Until AURIC decides, assume the request may change scope; triage sets the real answer.
          scope_impact: "possible",
          approval_state: "pending",
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.event(r.id, actorId, "submitted", null, "submitted", null);
      await recordActivity({ projectId: r.project_id, actorId, kind: "request_submitted", text: `Request submitted: ${r.title}.` });
      await this.audit.record({ actorId, action: "workspace.request.submitted", resourceType: "workspace_request", resourceId: r.id, after: r });
      return r;
    });
    await this.directory.refresh(org, created.project_id);
    return camel(created);
  }

  /** AURIC decides whether the request changes scope. No impact needs no approval; confirmed impact does. */
  async triage(id: string, scopeImpact: "none" | "confirmed", note: string | undefined, actorId: string) {
    return this.mutate(id, actorId, async (r) => {
      if (!OPEN.includes(r.status as Status) || r.status === "in_progress") {
        throw Conflict("workspace.request_not_triageable", "This request can no longer be triaged.");
      }
      if (r.approval_state === "approved" || r.approval_state === "declined") {
        throw Conflict("workspace.request_decided", "The scope decision for this request has already been made.");
      }
      const set =
        scopeImpact === "none"
          ? { scope_impact: "none" as const, approval_state: "not_required" as const }
          : { scope_impact: "confirmed" as const, approval_state: "pending" as const };
      const status = r.status === "submitted" ? ("in_review" as const) : (r.status as Status);
      await this.event(id, actorId, "triaged", r.status, status, note ?? `Scope impact: ${scopeImpact}.`);
      return { set: { ...set, status }, activity: scopeImpact === "none" ? "Request reviewed: within current scope." : "Request reviewed: outside current scope, awaiting AURIC approval.", action: "workspace.request.triaged" };
    });
  }

  /** The recorded approval (or refusal) of out-of-scope work, attributed to the deciding member. */
  async decide(id: string, decision: "approved" | "declined", note: string | undefined, actorId: string) {
    return this.mutate(id, actorId, async (r) => {
      if (r.approval_state !== "pending") throw Conflict("workspace.request_not_pending", "This request does not need a scope decision.");
      const now = new Date();
      const base = { approval_state: decision, approval_note: note ?? null, approved_by: actorId, approved_at: now };
      if (decision === "approved") {
        const status = r.status === "submitted" ? ("in_review" as const) : (r.status as Status);
        await this.event(id, actorId, "approved", r.status, status, note ?? null);
        return { set: { ...base, scope_impact: "confirmed" as const, status }, activity: "Out-of-scope work approved by AURIC.", action: "workspace.request.approved" };
      }
      await this.event(id, actorId, "declined", r.status, "declined", note ?? null);
      return { set: { ...base, status: "declined" as const }, activity: "Request declined by AURIC.", action: "workspace.request.declined" };
    });
  }

  async setStatus(id: string, next: Exclude<Status, "submitted" | "declined" | "cancelled">, note: string | undefined, actorId: string) {
    return this.mutate(id, actorId, async (r) => {
      const from = r.status as Status;
      if (!TRANSITIONS[from].includes(next)) {
        throw Conflict("workspace.invalid_transition", `A request that is ${from.replace("_", " ")} cannot move to ${next.replace("_", " ")}.`);
      }
      if ((next === "in_progress" || next === "done") && r.approval_state !== "approved" && r.approval_state !== "not_required") {
        throw Conflict("workspace.approval_required", "Out-of-scope work needs AURIC approval before it can start.");
      }
      await this.event(id, actorId, "status", from, next, note ?? null);
      return { set: { status: next }, activity: `Request moved to ${next.replace("_", " ")}.`, action: "workspace.request.status_changed" };
    });
  }

  async assign(id: string, ownerUserId: string | null, actorId: string) {
    return this.mutate(id, actorId, async (r) => {
      await this.event(id, actorId, "assigned", r.status, r.status, ownerUserId ? "Owner assigned." : "Owner cleared.");
      return { set: { owner_user_id: ownerUserId }, activity: null, action: "workspace.request.assigned" };
    });
  }

  /** A client withdraws their own request while it is still undecided and unstarted. */
  async cancel(id: string, actorId: string) {
    return this.mutate(id, actorId, async (r) => {
      if (r.requested_by !== actorId) throw Forbidden("workspace.not_requester", "Only the person who submitted a request can cancel it.");
      if (!["submitted", "in_review", "awaiting_client"].includes(r.status)) {
        throw Conflict("workspace.request_not_cancellable", "This request has already started or finished.");
      }
      await this.event(id, actorId, "cancelled", r.status, "cancelled", null);
      return { set: { status: "cancelled" as const }, activity: "Request cancelled by the client.", action: "workspace.request.cancelled" };
    });
  }

  private async mutate(
    id: string,
    actorId: string,
    fn: (current: { status: string; approval_state: string; requested_by: string; project_id: string }) => Promise<{ set: Record<string, unknown>; activity: string | null; action: string }>,
  ) {
    const org = currentOrg();
    const after = await this.uow.transaction(async () => {
      const before = await workspaceDb().selectFrom("workspace_requests").selectAll().where("id", "=", id).executeTakeFirst();
      if (!before) throw NotFound("workspace.request_not_found", "Request not found.");
      const { set, activity, action } = await fn(before);
      const updated = await workspaceDb().updateTable("workspace_requests").set(set as never).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      if (activity) await recordActivity({ projectId: updated.project_id, actorId, kind: "request_update", text: `${activity} (${updated.title})` });
      await this.audit.record({ actorId, action, resourceType: "workspace_request", resourceId: id, before, after: updated });
      return updated;
    });
    await this.directory.refresh(org, after.project_id);
    return camel(after);
  }

  private async event(requestId: string, actorId: string, type: string, from: string | null, to: string | null, note: string | null) {
    await workspaceDb()
      .insertInto("workspace_request_events")
      .values({ id: workspaceId("wre"), organization_id: currentOrg(), request_id: requestId, actor_id: actorId, event_type: type, from_status: from, to_status: to, note })
      .execute();
  }
}
