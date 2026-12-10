import { Injectable } from "@nestjs/common";
import { readInTenant } from "@core/kernel/db/db.js";
import { ValidationError } from "@core/kernel/errors.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { can } from "../shared/support.js";

export type CalendarEvent = {
  id: string;
  kind: "milestone" | "task" | "project_start" | "project_due";
  date: string;
  title: string;
  projectId: string;
  projectName: string;
  done: boolean;
  status?: string;
  link: string;
};

const iso = (d: Date | string | null) => (d == null ? null : typeof d === "string" ? d.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);

/**
 * The calendar: milestones, task deadlines and project start / due dates between two dates. Every row is read under the
 * caller's row-level security, so each person sees only their own: a client their company's milestones and project
 * dates (never tasks, which are internal), a team member their projects and tasks, a manager theirs, an admin all.
 */
@Injectable()
export class CalendarService {
  async events(range: { from: string; to: string }, p: Principal): Promise<CalendarEvent[]> {
    const { from, to } = range;
    if (to < from) throw ValidationError("workspace.bad_range", "The end of the range is before its start.");
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days > 400) throw ValidationError("workspace.range_too_long", "Ask for at most about a year at a time.");

    return readInTenant(async () => {
      const db = workspaceDb();
      const milestones = await db
        .selectFrom("workspace_milestones as m")
        .innerJoin("workspace_projects as pr", "pr.id", "m.project_id")
        .select(["m.id", "m.title", "m.due_on", "m.completed_at", "pr.id as project_id", "pr.name as project_name"])
        .where("m.due_on", ">=", from as never)
        .where("m.due_on", "<=", to as never)
        .execute();
      const projects = await db
        .selectFrom("workspace_projects")
        .select(["id", "name", "start_on", "due_on", "status"])
        .where((eb) => eb.or([eb.and([eb("start_on", ">=", from as never), eb("start_on", "<=", to as never)]), eb.and([eb("due_on", ">=", from as never), eb("due_on", "<=", to as never)])]))
        .execute();
      const tasks = can(p, "read:task")
        ? await db
            .selectFrom("workspace_tasks as t")
            .innerJoin("workspace_projects as pr", "pr.id", "t.project_id")
            .select(["t.id", "t.title", "t.due_on", "t.status", "pr.id as project_id", "pr.name as project_name"])
            .where("t.due_on", ">=", from as never)
            .where("t.due_on", "<=", to as never)
            .execute()
        : [];

      const out: CalendarEvent[] = [];
      for (const m of milestones) out.push({ id: m.id, kind: "milestone", date: iso(m.due_on)!, title: m.title, projectId: m.project_id, projectName: m.project_name, done: !!m.completed_at, link: `#/projects/${m.project_id}` });
      for (const t of tasks) out.push({ id: t.id, kind: "task", date: iso(t.due_on)!, title: t.title, projectId: t.project_id, projectName: t.project_name, done: t.status === "completed", status: t.status, link: `#/tasks/${t.id}` });
      for (const pr of projects) {
        const s = iso(pr.start_on);
        const d = iso(pr.due_on);
        if (s && s >= from && s <= to) out.push({ id: `${pr.id}:start`, kind: "project_start", date: s, title: pr.name, projectId: pr.id, projectName: pr.name, done: false, link: `#/projects/${pr.id}` });
        if (d && d >= from && d <= to) out.push({ id: `${pr.id}:due`, kind: "project_due", date: d, title: pr.name, projectId: pr.id, projectName: pr.name, done: pr.status === "completed", link: `#/projects/${pr.id}` });
      }
      return out.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
    });
  }
}
