import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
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
import { camel, namesFor, systemDb } from "../shared/support.js";
import { managersOf, managesProject, visibleProject } from "../shared/access.js";

export type TaskStatus = "todo" | "in_progress" | "in_review" | "revision_needed" | "completed";
export type TaskPriority = "low" | "normal" | "high" | "urgent";

export interface TaskInput {
  title: string;
  description?: string;
  assigneeId?: string | null;
  priority?: TaskPriority;
  dueOn?: string | null;
}

/** What the assignee may move a task to, from where. Everything else is a reviewer's decision. */
const ASSIGNEE_MOVES: Record<TaskStatus, TaskStatus[]> = {
  todo: ["in_progress"],
  in_progress: ["todo"],
  revision_needed: ["in_progress"],
  in_review: [],
  completed: [],
};

/**
 * Tasks: the unit of work on a project. Internal only; clients never see a task (row-level security).
 *
 * - The admin or the project's manager creates a task and assigns it to a team member. Assigning someone also puts
 *   them on the project team, so they can open the project and its files.
 * - The assignee starts it and submits it for review (with a note and, if they like, files attached to the task).
 * - The manager approves it (completed) or asks for a revision (revision needed, with a reason); the assignee picks
 *   it up again.
 *
 * Who reaches which task is decided by the database (admins: all; managers: their projects; members: their own
 * tasks). Who may make which move is decided here: the assignee moves their own work forward, reviewers decide.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly notifier: Notifier,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // ── Reads ──────────────────────────────────────────────────────────────────

  async list(filter: { projectId?: string; mine?: boolean; status?: TaskStatus }, p: Principal) {
    return readInTenant(async () => {
      let q = workspaceDb()
        .selectFrom("workspace_tasks as t")
        .innerJoin("workspace_projects as pr", "pr.id", "t.project_id")
        .select(["t.id", "t.project_id", "t.title", "t.assignee_id", "t.priority", "t.status", "t.due_on", "t.submitted_at", "t.completed_at", "t.created_at", "t.updated_at", "pr.name as project_name"]);
      if (filter.projectId) q = q.where("t.project_id", "=", filter.projectId);
      if (filter.mine) q = q.where("t.assignee_id", "=", p.userId);
      if (filter.status) q = q.where("t.status", "=", filter.status);
      const rows = await q
        .orderBy(sql`case t.status when 'revision_needed' then 0 when 'in_review' then 1 when 'in_progress' then 2 when 'todo' then 3 else 4 end`)
        .orderBy("t.due_on")
        .limit(500)
        .execute();
      const names = await namesFor(rows.map((r) => r.assignee_id));
      return rows.map((r) => ({ ...camel(r), assigneeName: r.assignee_id ? (names.get(r.assignee_id)?.name ?? "Team member") : null }));
    });
  }

  async get(id: string, p: Principal) {
    return readInTenant(async () => {
      const task = await this.require(id);
      const [project, comments, files, canReview] = await Promise.all([
        workspaceDb().selectFrom("workspace_projects").select(["id", "name", "organization_id"]).where("id", "=", task.project_id).executeTakeFirst(),
        workspaceDb().selectFrom("workspace_task_comments").selectAll().where("task_id", "=", id).orderBy("created_at").execute(),
        workspaceDb().selectFrom("workspace_files").select(["id", "name", "content_type", "byte_size", "uploaded_by", "created_at", "visibility"]).where("task_id", "=", id).orderBy("created_at", "desc").execute(),
        managesProject(p, task.project_id),
      ]);
      const names = await namesFor([task.assignee_id, task.created_by, ...comments.map((c) => c.author_id), ...files.map((f) => f.uploaded_by)]);
      return {
        ...camel(task),
        projectName: project?.name ?? null,
        assigneeName: task.assignee_id ? (names.get(task.assignee_id)?.name ?? "Team member") : null,
        createdByName: names.get(task.created_by)?.name ?? "AURIC",
        canReview,
        isAssignee: task.assignee_id === p.userId,
        comments: comments.map((c) => ({ ...camel(c), authorName: names.get(c.author_id)?.name ?? "AURIC" })),
        files: files.map((f) => ({ ...camel(f), byteSize: Number(f.byte_size), uploadedByName: names.get(f.uploaded_by)?.name ?? "AURIC" })),
      };
    });
  }

  // ── Create and edit (admin or the project's manager) ──────────────────────

  async create(projectId: string, input: TaskInput, p: Principal) {
    if (input.assigneeId) await this.requireActiveStaff(input.assigneeId);
    const task = await this.uow.transaction(async () => {
      const project = await visibleProject(projectId);
      if (!(await managesProject(p, projectId))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can create tasks here.");
      if (project.status === "archived") throw Conflict("workspace.project_archived", "This project is archived.");
      if (input.assigneeId) await this.ensureOnTeam(project, input.assigneeId, p.userId);
      const row = await workspaceDb()
        .insertInto("workspace_tasks")
        .values({
          id: workspaceId("wtk"),
          organization_id: project.organization_id,
          project_id: projectId,
          title: input.title,
          description: input.description ?? "",
          assignee_id: input.assigneeId ?? null,
          created_by: p.userId,
          priority: input.priority ?? "normal",
          due_on: input.dueOn ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.task.created", resourceType: "workspace_task", resourceId: row.id, after: row });
      return { ...row, projectName: project.name };
    });
    if (task.assignee_id) await this.notifyAssigned(task.assignee_id, task.id, task.title, task.projectName, p.userId);
    return camel(task);
  }

  async update(id: string, patch: Partial<TaskInput>, p: Principal) {
    if (patch.assigneeId) await this.requireActiveStaff(patch.assigneeId);
    const { before, after, projectName } = await this.uow.transaction(async () => {
      const before = await this.require(id);
      if (!(await managesProject(p, before.project_id))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can edit this task.");
      const project = await visibleProject(before.project_id);
      const set: Record<string, unknown> = {};
      if (patch.title !== undefined) set.title = patch.title;
      if (patch.description !== undefined) set.description = patch.description;
      if (patch.priority !== undefined) set.priority = patch.priority;
      if (patch.dueOn !== undefined) set.due_on = patch.dueOn;
      if (patch.assigneeId !== undefined) {
        set.assignee_id = patch.assigneeId;
        if (patch.assigneeId) await this.ensureOnTeam(project, patch.assigneeId, p.userId);
      }
      if (!Object.keys(set).length) return { before, after: before, projectName: project.name };
      const after = await workspaceDb().updateTable("workspace_tasks").set(set as never).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.task.updated", resourceType: "workspace_task", resourceId: id, before, after });
      return { before, after, projectName: project.name };
    });
    if (after.assignee_id && after.assignee_id !== before.assignee_id) await this.notifyAssigned(after.assignee_id, id, after.title, projectName, p.userId);
    return camel(after);
  }

  async remove(id: string, p: Principal) {
    await this.uow.transaction(async () => {
      const task = await this.require(id);
      if (!(await managesProject(p, task.project_id))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can delete this task.");
      await workspaceDb().deleteFrom("workspace_tasks").where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.task.deleted", resourceType: "workspace_task", resourceId: id, before: task });
    });
  }

  // ── Status ─────────────────────────────────────────────────────────────────

  /**
   * Move a task. The assignee: todo -> in progress, back to todo, and revision needed -> in progress (submitting is
   * its own action). A reviewer (the project's manager or an admin) may set any status.
   */
  async setStatus(id: string, status: TaskStatus, p: Principal) {
    const r = await this.uow.transaction(async () => {
      const task = await this.require(id);
      const reviewer = await managesProject(p, task.project_id);
      if (!reviewer) {
        if (task.assignee_id !== p.userId) throw Forbidden("workspace.not_your_task", "This task is not assigned to you.");
        if (!ASSIGNEE_MOVES[task.status].includes(status)) {
          throw Forbidden("workspace.task_move_not_allowed", status === "completed" || status === "revision_needed" ? "Only the project manager decides that. Submit the task for review instead." : "You cannot move this task there.");
        }
      }
      if (task.status === status) return { task, changed: false };
      const now = this.clock.now();
      const after = await workspaceDb()
        .updateTable("workspace_tasks")
        .set({ status, completed_at: status === "completed" ? now : null, ...(status === "in_review" ? { submitted_at: now } : {}) })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.task.status_changed", resourceType: "workspace_task", resourceId: id, before: { status: task.status }, after: { status } });
      return { task: after, changed: true };
    });
    return camel(r.task);
  }

  /** The assignee hands the work in: status becomes "in review", with a note; the managers are told. */
  async submit(id: string, note: string, p: Principal) {
    const r = await this.uow.transaction(async () => {
      const task = await this.require(id);
      if (task.assignee_id !== p.userId) throw Forbidden("workspace.not_your_task", "Only the person assigned to this task can submit it.");
      if (!["todo", "in_progress", "revision_needed"].includes(task.status)) throw Conflict("workspace.task_not_open", "This task is not open for submission.");
      const now = this.clock.now();
      const after = await workspaceDb().updateTable("workspace_tasks").set({ status: "in_review", submitted_at: now, completed_at: null }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await this.addComment(task, p.userId, "submission", note);
      await this.audit.record({ actorId: p.userId, action: "workspace.task.submitted", resourceType: "workspace_task", resourceId: id, before: { status: task.status }, after: { status: "in_review" } });
      return after;
    });
    const project = await readInTenant(() => visibleProject(r.project_id));
    await this.notifier.notify(await managersOf(r.project_id), { type: "workspace.task.submitted", title: "Task submitted for review", body: `"${r.title}" on ${project.name} is ready for your review.`, link: `#/tasks/${id}` }, p.userId);
    return camel(r);
  }

  /** A reviewer decides on a submitted task: approve (completed) or ask for a revision (with a reason). */
  async review(id: string, decision: "approve" | "revise", note: string, p: Principal) {
    if (decision === "revise" && !note.trim()) throw ValidationError("workspace.revision_reason", "Say what needs to change.");
    const r = await this.uow.transaction(async () => {
      const task = await this.require(id);
      if (!(await managesProject(p, task.project_id))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can review this task.");
      if (task.status !== "in_review") throw Conflict("workspace.task_not_in_review", "Only a task that was submitted for review can be approved or sent back.");
      const status: TaskStatus = decision === "approve" ? "completed" : "revision_needed";
      const after = await workspaceDb()
        .updateTable("workspace_tasks")
        .set({ status, completed_at: status === "completed" ? this.clock.now() : null })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.addComment(task, p.userId, decision === "approve" ? "approval" : "revision_request", note);
      await this.audit.record({ actorId: p.userId, action: decision === "approve" ? "workspace.task.approved" : "workspace.task.revision_requested", resourceType: "workspace_task", resourceId: id, after: { status, note } });
      return after;
    });
    if (r.assignee_id) {
      await this.notifier.notify(
        [r.assignee_id],
        decision === "approve"
          ? { type: "workspace.task.approved", title: "Task approved", body: `"${r.title}" was approved.`, link: `#/tasks/${id}` }
          : { type: "workspace.task.revision_requested", title: "Revision requested", body: `"${r.title}" needs changes: ${note}`, link: `#/tasks/${id}` },
        p.userId,
      );
    }
    return camel(r);
  }

  /** A comment on a task (the assignee or a reviewer; row-level security decides who reaches it). */
  async comment(id: string, body: string, p: Principal) {
    const r = await this.uow.transaction(async () => {
      const task = await this.require(id);
      const reviewer = await managesProject(p, task.project_id);
      if (!reviewer && task.assignee_id !== p.userId) throw Forbidden("workspace.not_your_task", "This task is not assigned to you.");
      const c = await this.addComment(task, p.userId, "comment", body);
      return { c, task, reviewer };
    });
    // The other side of the conversation hears about it.
    const to = r.reviewer ? [r.task.assignee_id] : await managersOf(r.task.project_id);
    await this.notifier.notify(to, { type: "workspace.task.comment", title: "New comment on a task", body: `"${r.task.title}": ${body.slice(0, 140)}`, link: `#/tasks/${id}` }, p.userId);
    return camel(r.c);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async addComment(task: { id: string; organization_id: string; project_id: string }, authorId: string, kind: "comment" | "submission" | "approval" | "revision_request", body: string) {
    return workspaceDb()
      .insertInto("workspace_task_comments")
      .values({ id: workspaceId("wtc"), organization_id: task.organization_id, project_id: task.project_id, task_id: task.id, author_id: authorId, kind, body })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  private async require(id: string) {
    const t = await workspaceDb().selectFrom("workspace_tasks").selectAll().where("id", "=", id).executeTakeFirst();
    if (!t) throw NotFound("workspace.task_not_found", "Task not found.");
    return t;
  }

  /** Put the assignee on the project team (as a member) if they are not on it yet. */
  private async ensureOnTeam(project: { id: string; organization_id: string }, userId: string, actorId: string) {
    await workspaceDb()
      .insertInto("workspace_project_members")
      .values({ id: workspaceId("wpm"), organization_id: project.organization_id, project_id: project.id, user_id: userId, responsibility: "Team member", added_by: actorId })
      .onConflict((oc) => oc.columns(["project_id", "user_id"]).doNothing())
      .execute();
  }

  private async notifyAssigned(userId: string, taskId: string, title: string, projectName: string, actorId: string) {
    await this.notifier.notify([userId], { type: "workspace.task.assigned", title: "New task assigned", body: `"${title}" on ${projectName}.`, link: `#/tasks/${taskId}` }, actorId);
  }

  /** Only active AURIC staff can be assigned a task. */
  private async requireActiveStaff(userId: string) {
    const r = await sql<{ ok: boolean }>`
      select exists(
        select 1 from organization_members m
          join organizations o on o.id = m.organization_id
          join users u on u.id = m.user_id
         where m.user_id = ${userId} and o.settings ->> 'workspaceKind' = 'internal' and u.status in ('active', 'pending')
      ) as ok`.execute(systemDb());
    if (r.rows[0]?.ok !== true) throw ValidationError("workspace.not_staff", "Tasks can only be assigned to AURIC team members.");
  }
}
