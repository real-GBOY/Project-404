import { Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { NotFound } from "@core/kernel/errors.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { can, currentOrg, namesFor, systemDb } from "../shared/support.js";

/** The admin's dashboard numbers and what the signed-in person is looking at. */
@Injectable()
export class OverviewService {
  /** Admin overview: every figure comes from tables admin row-level security already opens. */
  async adminOverview() {
    return readInTenant(async () => {
      const db = workspaceDb();
      const [companies, statuses, milestones, updates] = await Promise.all([
        db.selectFrom("workspace_companies").select(sql<string>`count(*)`.as("n")).where("status", "!=", "archived").executeTakeFirstOrThrow(),
        sql<{ status: string; n: string; avg: string | null }>`
          select status, count(*) as n, round(avg(progress_pct)) as avg from workspace_projects group by status`.execute(currentExecutor()),
        db
          .selectFrom("workspace_milestones as m")
          .innerJoin("workspace_projects as p", "p.id", "m.project_id")
          .select(["m.id", "m.title", "m.due_on", "p.id as project_id", "p.name as project_name", "p.organization_id"])
          .where("m.completed_at", "is", null)
          .orderBy("m.due_on")
          .limit(6)
          .execute(),
        db
          .selectFrom("workspace_updates as u")
          .innerJoin("workspace_projects as p", "p.id", "u.project_id")
          .select(["u.id", "u.title", "u.created_at", "u.author_id", "u.published_at", "p.id as project_id", "p.name as project_name"])
          .orderBy("u.created_at", "desc")
          .limit(6)
          .execute(),
      ]);
      const auricOrg = currentOrg();
      const teamRows = await sql<{ n: string }>`
        select count(*) as n from organization_members m join users u on u.id = m.user_id
         where m.organization_id = ${auricOrg} and u.status <> 'disabled'`.execute(systemDb());
      const team = Number(teamRows.rows[0]?.n ?? 0);
      const by = Object.fromEntries(statuses.rows.map((s) => [s.status, Number(s.n)]));
      const active = statuses.rows.filter((s) => s.status === "planning" || s.status === "in_progress");
      const activeCount = active.reduce((n, s) => n + Number(s.n), 0);
      const avg = activeCount ? Math.round(active.reduce((n, s) => n + Number(s.avg ?? 0) * Number(s.n), 0) / activeCount) : 0;
      const names = await namesFor(updates.map((u) => u.author_id));
      return {
        companies: Number(companies.n),
        teamMembers: team,
        projects: { planning: by.planning ?? 0, inProgress: by.in_progress ?? 0, onHold: by.on_hold ?? 0, completed: by.completed ?? 0 },
        averageProgress: avg,
        upcomingMilestones: milestones.map((m) => ({ id: m.id, title: m.title, dueOn: m.due_on, projectId: m.project_id, projectName: m.project_name })),
        latestUpdates: updates.map((u) => ({ id: u.id, title: u.title, createdAt: u.created_at, projectId: u.project_id, projectName: u.project_name, authorName: names.get(u.author_id)?.name ?? "AURIC", visibleToClient: u.published_at != null })),
      };
    });
  }

  /** Who is looking: an AURIC admin, a team member, or a client user (and which company). */
  async context(p: Principal) {
    const org = currentOrg();
    const row = (
      await sql<{ name: string; kind: string | null }>`
        select name, settings ->> 'workspaceKind' as kind from organizations where id = ${org}`.execute(systemDb())
    ).rows[0];
    if (!row) throw NotFound("workspace.org_not_found", "Organization not found.");
    const internal = row.kind === "internal";
    const role = internal ? (can(p, "manage:company") ? "admin" : "team") : "client";
    return { organizationId: org, organizationName: row.name, role, kind: internal ? "internal" : "client", isStaff: internal };
  }
}
