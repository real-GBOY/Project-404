import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { Conflict, NotFound, ValidationError } from "@core/kernel/errors.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, camelAll, currentOrg, recordActivity, slugify } from "../shared/support.js";
import type {
  CreateMilestoneBody,
  CreatePhaseBody,
  CreateProjectBody,
  CreateTaskBody,
  UpdateMilestoneBody,
  UpdatePhaseBody,
  UpdateProjectBody,
  UpdateTaskBody,
} from "../validation/schemas.js";
import { DirectoryService } from "./directory.service.js";
import { SunService } from "./sun.service.js";

/** A second milestone on the same ray hits the unique index: say so plainly. */
const rayTaken = (err: unknown) => {
  const e = err as { code?: string; constraint?: string };
  if (e.code === "23505" && e.constraint === "workspace_milestones_ray_uq") {
    return Conflict("workspace.ray_taken", "That ray already has a milestone. Choose another ray or clear the other one first.");
  }
  return err;
};

/** DATE columns take plain `YYYY-MM-DD` strings, so no timezone can shift a calendar day. */
const asDate = (v: string | null | undefined) => v ?? null;

@Injectable()
export class ProjectsService {
  constructor(
    private readonly directory: DirectoryService,
    private readonly sun: SunService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  // ── Reads (row-level security decides what the caller may see) ─────────────

  async list() {
    return readInTenant(async () => {
      const projects = await workspaceDb().selectFrom("workspace_projects").selectAll().orderBy("created_at", "desc").execute();
      const out = [];
      for (const p of projects) out.push({ ...camel(p), progressPct: await this.progress(p.id, p.manual_progress_pct) });
      return out;
    });
  }

  async get(id: string) {
    return readInTenant(async () => {
      const db = workspaceDb();
      const project = await db.selectFrom("workspace_projects").selectAll().where("id", "=", id).executeTakeFirst();
      if (!project) throw NotFound("workspace.project_not_found", "Project not found.");
      const [phases, milestones, tasks] = await Promise.all([
        db.selectFrom("workspace_phases").selectAll().where("project_id", "=", id).orderBy("position").execute(),
        db.selectFrom("workspace_milestones").selectAll().where("project_id", "=", id).orderBy("due_on").execute(),
        db.selectFrom("workspace_tasks").selectAll().where("project_id", "=", id).orderBy("created_at").execute(),
      ]);
      return {
        ...camel(project),
        progressPct: await this.progress(id, project.manual_progress_pct),
        phases: camelAll(phases),
        milestones: camelAll(milestones),
        tasks: camelAll(tasks),
        team: await this.team(id),
      };
    });
  }

  async activity(projectId: string) {
    return readInTenant(async () =>
      camelAll(
        await workspaceDb()
          .selectFrom("workspace_activity")
          .selectAll()
          .where("project_id", "=", projectId)
          .orderBy("created_at", "desc")
          .limit(100)
          .execute(),
      ),
    );
  }

  /** Progress: manual override, else the share of client-visible tasks completed. */
  private async progress(projectId: string, manual: number | null): Promise<number> {
    if (manual !== null) return manual;
    const r = await workspaceDb()
      .selectFrom("workspace_tasks")
      .select([sql<string>`count(*)`.as("total"), sql<string>`count(completed_at)`.as("done")])
      .where("project_id", "=", projectId)
      // Progress is what the client is shown, so internal-only tasks never count (staff and client see the same figure).
      .where("client_visible", "=", true)
      .executeTakeFirstOrThrow();
    const total = Number(r.total);
    return total === 0 ? 0 : Math.round((100 * Number(r.done)) / total);
  }

  private async team(projectId: string) {
    const members = await workspaceDb().selectFrom("workspace_project_members").selectAll().where("project_id", "=", projectId).execute();
    if (members.length === 0) return [];
    const names = await runAsSystem(async () => {
      const r = await sql<{ id: string; display_name: string | null; email: string }>`
        select id, display_name, email from users where id = any(${members.map((m) => m.user_id)})`.execute(currentExecutor());
      return new Map(r.rows.map((u) => [u.id, u]));
    });
    return members.map((m) => ({
      userId: m.user_id,
      memberRole: m.member_role,
      kind: m.kind,
      displayName: names.get(m.user_id)?.display_name ?? names.get(m.user_id)?.email ?? m.user_id,
    }));
  }

  // ── Projects ───────────────────────────────────────────────────────────────

  async create(body: CreateProjectBody, actorId: string) {
    const org = currentOrg();
    const owner = body.ownerUserId ?? actorId;
    await this.requireOrgMember(owner, true);
    const slug = slugify(body.name);
    const project = await this.uow.transaction(async () => {
      const dupe = await workspaceDb().selectFrom("workspace_projects").select("id").where("slug", "=", slug).executeTakeFirst();
      if (dupe) throw Conflict("workspace.project_exists", "A project with this name already exists for this client.");
      const created = await workspaceDb()
        .insertInto("workspace_projects")
        .values({
          id: workspaceId("wpr"),
          organization_id: org,
          name: body.name,
          slug,
          kind: body.kind,
          summary: body.summary,
          objectives: JSON.stringify(body.objectives) as never,
          start_on: asDate(body.startOn),
          due_on: asDate(body.dueOn),
          owner_user_id: owner,
          created_by: actorId,
          contract_signed_on: asDate(body.contractSignedOn),
          core_services: JSON.stringify(body.coreServices) as never,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await workspaceDb()
        .insertInto("workspace_project_members")
        .values({ id: workspaceId("wpm"), organization_id: org, project_id: created.id, user_id: owner, member_role: "Project lead", kind: "staff", added_by: actorId })
        .execute();
      await recordActivity({ projectId: created.id, actorId, kind: "project_created", text: `Project "${created.name}" was created.` });
      await this.audit.record({ actorId, action: "workspace.project.created", resourceType: "workspace_project", resourceId: created.id, after: created });
      return created;
    });
    await this.directory.refresh(org, project.id);
    return camel(project);
  }

  async update(id: string, body: UpdateProjectBody, actorId: string) {
    const org = currentOrg();
    if (body.ownerUserId) await this.requireOrgMember(body.ownerUserId, true);
    const updated = await this.uow.transaction(async () => {
      const before = await workspaceDb().selectFrom("workspace_projects").selectAll().where("id", "=", id).executeTakeFirst();
      if (!before) throw NotFound("workspace.project_not_found", "Project not found.");
      const set: Record<string, unknown> = {};
      if (body.name !== undefined) set.name = body.name;
      if (body.kind !== undefined) set.kind = body.kind;
      if (body.summary !== undefined) set.summary = body.summary;
      if (body.objectives !== undefined) set.objectives = JSON.stringify(body.objectives);
      if (body.status !== undefined) set.status = body.status;
      if (body.manualProgressPct !== undefined) set.manual_progress_pct = body.manualProgressPct;
      if (body.startOn !== undefined) set.start_on = asDate(body.startOn);
      if (body.dueOn !== undefined) set.due_on = asDate(body.dueOn);
      if (body.ownerUserId !== undefined) set.owner_user_id = body.ownerUserId;
      if (body.contractSignedOn !== undefined) set.contract_signed_on = asDate(body.contractSignedOn);
      if (body.coreServices !== undefined) set.core_services = JSON.stringify(body.coreServices);
      const after = await workspaceDb().updateTable("workspace_projects").set(set as never).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      if (body.status && body.status !== before.status) {
        await recordActivity({ projectId: id, actorId, kind: "project_status", text: `Project status changed to ${body.status}.` });
      }
      await this.audit.record({ actorId, action: "workspace.project.updated", resourceType: "workspace_project", resourceId: id, before, after });
      return after;
    });
    await this.directory.refresh(org, id);
    return camel(updated);
  }

  // ── Team ───────────────────────────────────────────────────────────────────

  async addTeamMember(projectId: string, userId: string, memberRole: string, actorId: string) {
    const org = currentOrg();
    const kind = await this.requireOrgMember(userId, false);
    return this.uow.transaction(async () => {
      await this.requireProject(projectId);
      const exists = await workspaceDb().selectFrom("workspace_project_members").select("id").where("project_id", "=", projectId).where("user_id", "=", userId).executeTakeFirst();
      if (exists) throw Conflict("workspace.already_on_project", "That person is already on this project.");
      await workspaceDb()
        .insertInto("workspace_project_members")
        .values({ id: workspaceId("wpm"), organization_id: org, project_id: projectId, user_id: userId, member_role: memberRole, kind, added_by: actorId })
        .execute();
      await recordActivity({ projectId, actorId, kind: "team_changed", text: `A ${kind === "staff" ? "team member" : "client contact"} was added to the project as ${memberRole}.` });
      await this.audit.record({ actorId, action: "workspace.project.member_added", resourceType: "workspace_project", resourceId: projectId, after: { userId, memberRole, kind } });
      return { userId, memberRole, kind };
    });
  }

  async removeTeamMember(projectId: string, userId: string, actorId: string) {
    await this.uow.transaction(async () => {
      const project = await this.requireProject(projectId);
      if (project.owner_user_id === userId) throw Conflict("workspace.owner_required", "Reassign the project owner before removing them.");
      const r = await workspaceDb().deleteFrom("workspace_project_members").where("project_id", "=", projectId).where("user_id", "=", userId).executeTakeFirst();
      if (Number(r.numDeletedRows) === 0) throw NotFound("workspace.member_not_found", "That person is not on this project.");
      await this.audit.record({ actorId, action: "workspace.project.member_removed", resourceType: "workspace_project", resourceId: projectId, after: { userId } });
    });
  }

  /** The person must belong to the current organization; staff projects owners must be AURIC staff. Returns their kind. */
  private async requireOrgMember(userId: string, mustBeStaff: boolean): Promise<"staff" | "client"> {
    const org = currentOrg(); // read before switching to the system context, which has no active organization
    const r = await runAsSystem(async () => {
      const m = await sql<{ is_member: boolean; staff: boolean }>`
        select exists(select 1 from organization_members where organization_id = ${org} and user_id = ${userId}) as is_member,
               workspace_is_staff(${userId}) as staff`.execute(currentExecutor());
      return m.rows[0]!;
    });
    if (!r.is_member) throw ValidationError("workspace.not_in_organization", "That person has not been given access to this client.");
    if (mustBeStaff && !r.staff) throw ValidationError("workspace.owner_not_staff", "The project owner must be AURIC staff.");
    return r.staff ? "staff" : "client";
  }

  private async requireProject(id: string) {
    const p = await workspaceDb().selectFrom("workspace_projects").selectAll().where("id", "=", id).executeTakeFirst();
    if (!p) throw NotFound("workspace.project_not_found", "Project not found.");
    return p;
  }

  // ── Phases and milestones ──────────────────────────────────────────────────

  async createPhase(projectId: string, body: CreatePhaseBody, actorId: string) {
    const org = currentOrg();
    return this.uow.transaction(async () => {
      await this.requireProject(projectId);
      const max = await workspaceDb().selectFrom("workspace_phases").select(sql<number>`coalesce(max(position), 0)`.as("p")).where("project_id", "=", projectId).executeTakeFirstOrThrow();
      const phase = await workspaceDb()
        .insertInto("workspace_phases")
        .values({ id: workspaceId("wph"), organization_id: org, project_id: projectId, name: body.name, position: Number(max.p) + 1, status: body.status, starts_on: asDate(body.startsOn), ends_on: asDate(body.endsOn) })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.phase.created", resourceType: "workspace_phase", resourceId: phase.id, after: phase });
      return camel(phase);
    });
  }

  async updatePhase(id: string, body: UpdatePhaseBody, actorId: string) {
    return this.uow.transaction(async () => {
      const set: Record<string, unknown> = {};
      if (body.name !== undefined) set.name = body.name;
      if (body.status !== undefined) set.status = body.status;
      if (body.startsOn !== undefined) set.starts_on = asDate(body.startsOn);
      if (body.endsOn !== undefined) set.ends_on = asDate(body.endsOn);
      const phase = await workspaceDb().updateTable("workspace_phases").set(set as never).where("id", "=", id).returningAll().executeTakeFirst();
      if (!phase) throw NotFound("workspace.phase_not_found", "Phase not found.");
      await this.audit.record({ actorId, action: "workspace.phase.updated", resourceType: "workspace_phase", resourceId: id, after: phase });
      return camel(phase);
    });
  }

  async createMilestone(projectId: string, body: CreateMilestoneBody, actorId: string) {
    const org = currentOrg();
    return this.uow.transaction(async () => {
      await this.requireProject(projectId);
      const m = await workspaceDb()
        .insertInto("workspace_milestones")
        .values({
          id: workspaceId("wms"),
          organization_id: org,
          project_id: projectId,
          phase_id: body.phaseId ?? null,
          title: body.title,
          due_on: body.dueOn,
          ray: body.ray ?? null,
          service: body.service ?? null,
          deliverable_id: body.deliverableId ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow()
        .catch((e: unknown) => {
          throw rayTaken(e);
        });
      await this.audit.record({ actorId, action: "workspace.milestone.created", resourceType: "workspace_milestone", resourceId: m.id, after: m });
      return camel(m);
    });
  }

  async updateMilestone(id: string, body: UpdateMilestoneBody, actorId: string) {
    const org = currentOrg();
    const result = await this.uow.transaction(async () => {
      const set: Record<string, unknown> = {};
      if (body.title !== undefined) set.title = body.title;
      if (body.dueOn !== undefined) set.due_on = body.dueOn;
      if (body.phaseId !== undefined) set.phase_id = body.phaseId;
      if (body.completed !== undefined) set.completed_at = body.completed ? new Date() : null;
      if (body.ray !== undefined) set.ray = body.ray;
      if (body.service !== undefined) set.service = body.service;
      if (body.deliverableId !== undefined) set.deliverable_id = body.deliverableId;
      const before = await workspaceDb().selectFrom("workspace_milestones").select(["completed_at"]).where("id", "=", id).executeTakeFirst();
      const m = await workspaceDb()
        .updateTable("workspace_milestones")
        .set(set as never)
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirst()
        .catch((e: unknown) => {
          throw rayTaken(e);
        });
      if (!m) throw NotFound("workspace.milestone_not_found", "Milestone not found.");
      if (body.completed && !before?.completed_at) {
        await recordActivity({ projectId: m.project_id, actorId, kind: "milestone_reached", text: `Milestone reached: ${m.title}.` });
        // A ray with no deliverable lights when its milestone is complete.
        if (m.ray != null && m.deliverable_id == null) await this.sun.announce(m.project_id, actorId, [{ ray: m.ray, title: m.title }]);
      }
      await this.audit.record({ actorId, action: "workspace.milestone.updated", resourceType: "workspace_milestone", resourceId: id, after: m });
      return m;
    });
    await this.directory.refresh(org, result.project_id);
    return camel(result);
  }

  // ── Tasks ──────────────────────────────────────────────────────────────────

  async createTask(projectId: string, body: CreateTaskBody, actorId: string) {
    const org = currentOrg();
    const task = await this.uow.transaction(async () => {
      await this.requireProject(projectId);
      const t = await workspaceDb()
        .insertInto("workspace_tasks")
        .values({
          id: workspaceId("wtk"),
          organization_id: org,
          project_id: projectId,
          phase_id: body.phaseId ?? null,
          title: body.title,
          owner_user_id: body.ownerUserId ?? null,
          due_on: asDate(body.dueOn),
          client_visible: body.clientVisible,
          created_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.task.created", resourceType: "workspace_task", resourceId: t.id, after: t });
      return t;
    });
    await this.directory.refresh(org, projectId);
    return camel(task);
  }

  async updateTask(id: string, body: UpdateTaskBody, actorId: string) {
    const org = currentOrg();
    const task = await this.uow.transaction(async () => {
      const before = await workspaceDb().selectFrom("workspace_tasks").selectAll().where("id", "=", id).executeTakeFirst();
      if (!before) throw NotFound("workspace.task_not_found", "Task not found.");
      const set: Record<string, unknown> = {};
      if (body.title !== undefined) set.title = body.title;
      if (body.phaseId !== undefined) set.phase_id = body.phaseId;
      if (body.ownerUserId !== undefined) set.owner_user_id = body.ownerUserId;
      if (body.dueOn !== undefined) set.due_on = asDate(body.dueOn);
      if (body.clientVisible !== undefined) set.client_visible = body.clientVisible;
      if (body.completed !== undefined) set.completed_at = body.completed ? new Date() : null;
      const after = await workspaceDb().updateTable("workspace_tasks").set(set as never).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      if (body.completed && !before.completed_at) {
        await recordActivity({ projectId: after.project_id, actorId, kind: "task_done", text: `Task completed: ${after.title}.`, clientVisible: after.client_visible });
      }
      await this.audit.record({ actorId, action: "workspace.task.updated", resourceType: "workspace_task", resourceId: id, before, after });
      return after;
    });
    await this.directory.refresh(org, task.project_id);
    return camel(task);
  }
}
