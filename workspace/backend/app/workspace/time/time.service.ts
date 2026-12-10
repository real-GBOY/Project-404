import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, can, namesFor } from "../shared/support.js";
import { managesProject, visibleProject } from "../shared/access.js";

const isoDay = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);

export type TimeFilter = { projectId?: string; taskId?: string; userId?: string; from?: string; to?: string; unbilled?: boolean; billable?: boolean };

/**
 * Time tracking. Everyone on AURIC's team tracks their own time on the projects they are on, with a timer or by
 * logging minutes; a project's manager (and admins) see and correct the time on their projects. Row-level security
 * decides which entries a person reaches; the database freezes time once it is on an invoice and allows one running
 * timer per person.
 */
@Injectable()
export class TimeService {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async list(filter: TimeFilter, p: Principal) {
    // A person without review rights only ever sees their own time.
    const userId = can(p, "review:time") ? filter.userId : p.userId;
    return readInTenant(async () => {
      let q = workspaceDb()
        .selectFrom("workspace_time_entries as e")
        .innerJoin("workspace_projects as pr", "pr.id", "e.project_id")
        .leftJoin("workspace_tasks as t", "t.id", "e.task_id")
        .select([
          "e.id", "e.project_id", "e.task_id", "e.user_id", "e.work_date", "e.minutes", "e.started_at", "e.ended_at", "e.note", "e.billable", "e.invoice_id", "e.created_at",
          "pr.name as project_name", "t.title as task_title",
        ]);
      if (filter.projectId) q = q.where("e.project_id", "=", filter.projectId);
      if (filter.taskId) q = q.where("e.task_id", "=", filter.taskId);
      if (userId) q = q.where("e.user_id", "=", userId);
      if (filter.from) q = q.where("e.work_date", ">=", filter.from as never);
      if (filter.to) q = q.where("e.work_date", "<=", filter.to as never);
      if (filter.unbilled) q = q.where("e.invoice_id", "is", null).where("e.billable", "=", true).where("e.minutes", ">", 0);
      if (filter.billable !== undefined) q = q.where("e.billable", "=", filter.billable);
      const rows = await q.orderBy("e.work_date", "desc").orderBy("e.created_at", "desc").limit(2000).execute();
      const names = await namesFor(rows.map((r) => r.user_id));
      return rows.map((r) => ({ ...this.view(r), userName: names.get(r.user_id)?.name ?? "Team member" }));
    });
  }

  /** The caller's running timer, if any. */
  async running(p: Principal) {
    return readInTenant(async () => {
      const r = await workspaceDb()
        .selectFrom("workspace_time_entries as e")
        .innerJoin("workspace_projects as pr", "pr.id", "e.project_id")
        .leftJoin("workspace_tasks as t", "t.id", "e.task_id")
        .select(["e.id", "e.project_id", "e.task_id", "e.user_id", "e.work_date", "e.minutes", "e.started_at", "e.ended_at", "e.note", "e.billable", "e.invoice_id", "e.created_at", "pr.name as project_name", "t.title as task_title"])
        .where("e.user_id", "=", p.userId)
        .where("e.started_at", "is not", null)
        .where("e.ended_at", "is", null)
        .executeTakeFirst();
      return r ? this.view(r) : null;
    });
  }

  /** Start a timer. A timer already running for this person is stopped first (one at a time). */
  async start(input: { projectId: string; taskId?: string | null; note?: string; billable?: boolean }, p: Principal) {
    const stopped = await this.stop(p).catch(() => null);
    const row = await this.uow.transaction(async () => {
      const project = await visibleProject(input.projectId);
      if (input.taskId) await this.requireTask(input.taskId, input.projectId);
      const r = await workspaceDb()
        .insertInto("workspace_time_entries")
        .values({
          id: workspaceId("wte"),
          organization_id: project.organization_id,
          project_id: input.projectId,
          task_id: input.taskId ?? null,
          user_id: p.userId,
          work_date: sql`CURRENT_DATE` as never,
          minutes: 0,
          started_at: new Date(),
          note: input.note?.trim() ?? "",
          billable: input.billable ?? true,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.time.started", resourceType: "workspace_time_entry", resourceId: r.id, after: { projectId: r.project_id, taskId: r.task_id } });
      return r;
    });
    return { started: this.view(row), stopped };
  }

  /** Stop the caller's running timer and record its minutes (at least one). */
  async stop(p: Principal) {
    return this.uow.transaction(async () => {
      const db = workspaceDb();
      const r = await db.selectFrom("workspace_time_entries").selectAll().where("user_id", "=", p.userId).where("started_at", "is not", null).where("ended_at", "is", null).executeTakeFirst();
      if (!r) throw NotFound("workspace.no_timer", "No timer is running.");
      const now = new Date();
      const minutes = Math.min(1440, Math.max(1, Math.round((now.getTime() - new Date(r.started_at as unknown as string).getTime()) / 60000)));
      const after = await db.updateTable("workspace_time_entries").set({ ended_at: now, minutes }).where("id", "=", r.id).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.time.stopped", resourceType: "workspace_time_entry", resourceId: r.id, after: { minutes } });
      return this.view(after);
    });
  }

  /** Log time by hand (the caller's own; a manager may log for someone on their project). */
  async log(input: { projectId: string; taskId?: string | null; workDate: string; minutes: number; note?: string; billable?: boolean; userId?: string }, p: Principal) {
    const forUser = input.userId && input.userId !== p.userId ? input.userId : p.userId;
    if (forUser !== p.userId && !(can(p, "review:time") && (await managesProject(p, input.projectId)))) throw Forbidden("workspace.cannot_log_for_others", "Only this project's manager or an administrator can log time for someone else.");
    if (input.workDate > isoDay(new Date(Date.now() + 86_400_000))) throw ValidationError("workspace.time_in_future", "Time can't be logged for a future day.");
    return this.uow.transaction(async () => {
      const project = await visibleProject(input.projectId);
      if (input.taskId) await this.requireTask(input.taskId, input.projectId);
      const r = await workspaceDb()
        .insertInto("workspace_time_entries")
        .values({ id: workspaceId("wte"), organization_id: project.organization_id, project_id: input.projectId, task_id: input.taskId ?? null, user_id: forUser, work_date: input.workDate as never, minutes: input.minutes, note: input.note?.trim() ?? "", billable: input.billable ?? true })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.time.logged", resourceType: "workspace_time_entry", resourceId: r.id, after: { minutes: r.minutes, userId: forUser } });
      return this.view(r);
    });
  }

  async update(id: string, patch: { taskId?: string | null; workDate?: string; minutes?: number; note?: string; billable?: boolean }, p: Principal) {
    return this.uow.transaction(async () => {
      const db = workspaceDb();
      const e = await db.selectFrom("workspace_time_entries").selectAll().where("id", "=", id).executeTakeFirst();
      if (!e) throw NotFound("workspace.time_not_found", "Time entry not found.");
      await this.requireEditable(e, p);
      if (e.started_at && !e.ended_at && patch.minutes !== undefined) throw Conflict("workspace.timer_running", "Stop the timer before changing its minutes.");
      if (patch.taskId) await this.requireTask(patch.taskId, e.project_id);
      if (patch.workDate && patch.workDate > isoDay(new Date(Date.now() + 86_400_000))) throw ValidationError("workspace.time_in_future", "Time can't be logged for a future day.");
      const set = {
        ...(patch.taskId !== undefined ? { task_id: patch.taskId } : {}),
        ...(patch.workDate !== undefined ? { work_date: patch.workDate as never } : {}),
        ...(patch.minutes !== undefined ? { minutes: patch.minutes } : {}),
        ...(patch.note !== undefined ? { note: patch.note.trim() } : {}),
        ...(patch.billable !== undefined ? { billable: patch.billable } : {}),
      };
      if (!Object.keys(set).length) return this.view(e);
      const after = await db.updateTable("workspace_time_entries").set(set).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.time.updated", resourceType: "workspace_time_entry", resourceId: id, before: { minutes: e.minutes, billable: e.billable }, after: set });
      return this.view(after);
    });
  }

  async remove(id: string, p: Principal) {
    await this.uow.transaction(async () => {
      const db = workspaceDb();
      const e = await db.selectFrom("workspace_time_entries").selectAll().where("id", "=", id).executeTakeFirst();
      if (!e) throw NotFound("workspace.time_not_found", "Time entry not found.");
      await this.requireEditable(e, p);
      await db.deleteFrom("workspace_time_entries").where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.time.deleted", resourceType: "workspace_time_entry", resourceId: id, before: { minutes: e.minutes, projectId: e.project_id } });
    });
  }

  /** Totals for a set of entries the caller may see: minutes, billable minutes, by project and by person. */
  async summary(filter: TimeFilter, p: Principal) {
    const rows = await this.list(filter, p);
    const total = rows.reduce((n, r) => n + r.minutes, 0);
    const billable = rows.filter((r) => r.billable).reduce((n, r) => n + r.minutes, 0);
    const group = (key: (r: (typeof rows)[number]) => string, label: (r: (typeof rows)[number]) => string) => {
      const m = new Map<string, { id: string; name: string; minutes: number }>();
      for (const r of rows) {
        const k = key(r);
        const g = m.get(k) ?? { id: k, name: label(r), minutes: 0 };
        g.minutes += r.minutes;
        m.set(k, g);
      }
      return [...m.values()].sort((a, b) => b.minutes - a.minutes);
    };
    return { total, billable, byProject: group((r) => r.projectId, (r) => r.projectName), byPerson: group((r) => r.userId, (r) => r.userName) };
  }

  private async requireTask(taskId: string, projectId: string) {
    const t = await workspaceDb().selectFrom("workspace_tasks").select(["id", "project_id"]).where("id", "=", taskId).executeTakeFirst();
    if (!t || t.project_id !== projectId) throw NotFound("workspace.task_not_found", "Task not found on this project.");
  }

  /** Your own entries, or any on a project you manage (admins: all); never time already on an invoice. */
  private async requireEditable(e: { user_id: string; project_id: string; invoice_id: string | null }, p: Principal) {
    if (e.invoice_id) throw Conflict("workspace.time_invoiced", "This time is on an invoice and can't be changed. Void the invoice to change it.");
    if (e.user_id === p.userId) return;
    if (can(p, "review:time") && (can(p, "manage:company") || (await managesProject(p, e.project_id)))) return;
    throw Forbidden("workspace.cannot_edit_time", "You can change only your own time.");
  }

  private view(r: { id: string; project_id: string; task_id: string | null; user_id: string; work_date: unknown; minutes: number; started_at: unknown; ended_at: unknown; note: string; billable: boolean; invoice_id: string | null; created_at: unknown; project_name?: string; task_title?: string | null }) {
    const c = camel(r) as Record<string, unknown>;
    return {
      ...c,
      workDate: isoDay(r.work_date as Date | string),
      projectName: r.project_name ?? "",
      taskTitle: r.task_title ?? null,
      running: !!r.started_at && !r.ended_at,
      invoiced: !!r.invoice_id,
    } as { id: string; projectId: string; taskId: string | null; userId: string; workDate: string; minutes: number; startedAt: string | null; endedAt: string | null; note: string; billable: boolean; invoiceId: string | null; projectName: string; taskTitle: string | null; running: boolean; invoiced: boolean };
  }
}
