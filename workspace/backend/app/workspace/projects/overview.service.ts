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
      const [tasks, requests, invitations] = await Promise.all([
        sql<{ status: string; n: string }>`select status, count(*) as n from workspace_tasks group by status`.execute(currentExecutor()),
        sql<{ n: string }>`select count(*) as n from workspace_requests where status in ('submitted', 'under_review')`.execute(currentExecutor()),
        sql<{ n: string }>`select count(*) as n from workspace_invitations where accepted_at is null and revoked_at is null and expires_at > now()`.execute(currentExecutor()),
      ]);
      const taskBy = Object.fromEntries(tasks.rows.map((t) => [t.status, Number(t.n)]));
      const by = Object.fromEntries(statuses.rows.map((s) => [s.status, Number(s.n)]));
      const active = statuses.rows.filter((s) => s.status === "planning" || s.status === "in_progress");
      const activeCount = active.reduce((n, s) => n + Number(s.n), 0);
      const avg = activeCount ? Math.round(active.reduce((n, s) => n + Number(s.avg ?? 0) * Number(s.n), 0) / activeCount) : 0;
      const names = await namesFor(updates.map((u) => u.author_id));
      return {
        companies: Number(companies.n),
        teamMembers: team,
        projects: { planning: by.planning ?? 0, inProgress: by.in_progress ?? 0, onHold: by.on_hold ?? 0, completed: by.completed ?? 0, archived: by.archived ?? 0 },
        tasks: { open: (taskBy.todo ?? 0) + (taskBy.in_progress ?? 0) + (taskBy.revision_needed ?? 0), inReview: taskBy.in_review ?? 0, completed: taskBy.completed ?? 0 },
        openRequests: Number(requests.rows[0]?.n ?? 0),
        pendingInvitations: Number(invitations.rows[0]?.n ?? 0),
        averageProgress: avg,
        upcomingMilestones: milestones.map((m) => ({ id: m.id, title: m.title, dueOn: m.due_on, projectId: m.project_id, projectName: m.project_name })),
        latestUpdates: updates.map((u) => ({ id: u.id, title: u.title, createdAt: u.created_at, projectId: u.project_id, projectName: u.project_name, authorName: names.get(u.author_id)?.name ?? "AURIC", visibleToClient: u.published_at != null })),
      };
    });
  }

  /**
   * The signed-in person's own dashboard. Every number comes from rows their row-level security opens:
   * a project manager's projects and what waits for their review, a team member's tasks, a client's projects,
   * deliverables waiting for their answer, requests and shared updates.
   */
  async dashboard(p: Principal) {
    return readInTenant(async () => {
      const db = workspaceDb();
      const projects = await db
        .selectFrom("workspace_projects")
        .select(["id", "name", "status", "progress_pct", "due_on", "lead_user_id"])
        .where("status", "!=", "archived")
        .orderBy("due_on")
        .execute();
      const ids = projects.map((x) => x.id);
      const none = ["-"];
      if (can(p, "read:task")) {
        const [tasks, review, requests] = await Promise.all([
          db
            .selectFrom("workspace_tasks as t")
            .innerJoin("workspace_projects as pr", "pr.id", "t.project_id")
            .select(["t.id", "t.title", "t.status", "t.priority", "t.due_on", "t.project_id", "pr.name as project_name"])
            .where("t.assignee_id", "=", p.userId)
            .where("t.status", "!=", "completed")
            .orderBy("t.due_on")
            .limit(20)
            .execute(),
          can(p, "review:task")
            ? db
                .selectFrom("workspace_tasks as t")
                .innerJoin("workspace_projects as pr", "pr.id", "t.project_id")
                .innerJoin("workspace_project_members as m", (j) => j.onRef("m.project_id", "=", "t.project_id").on("m.user_id", "=", p.userId).on("m.project_role", "=", "manager"))
                .select(["t.id", "t.title", "t.status", "t.priority", "t.due_on", "t.assignee_id", "t.project_id", "pr.name as project_name"])
                .where("t.status", "=", "in_review")
                .orderBy("t.submitted_at")
                .limit(20)
                .execute()
            : Promise.resolve([]),
          can(p, "review:request")
            ? db.selectFrom("workspace_requests").select(["id", "title", "status", "kind", "project_id", "created_at"]).where("status", "in", ["submitted", "under_review"]).orderBy("created_at", "desc").limit(10).execute()
            : Promise.resolve([]),
        ]);
        const names = await namesFor(review.map((r) => r.assignee_id));
        return {
          kind: "internal" as const,
          projects: projects.map((x) => ({ id: x.id, name: x.name, status: x.status, progressPct: x.progress_pct, dueOn: x.due_on, managing: x.lead_user_id === p.userId })),
          myTasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, dueOn: t.due_on, projectId: t.project_id, projectName: t.project_name })),
          awaitingReview: review.map((t) => ({ id: t.id, title: t.title, dueOn: t.due_on, projectId: t.project_id, projectName: t.project_name, assigneeName: t.assignee_id ? (names.get(t.assignee_id)?.name ?? "Team member") : null })),
          openRequests: requests.map((r) => ({ id: r.id, title: r.title, status: r.status, kind: r.kind, projectId: r.project_id, createdAt: r.created_at })),
        };
      }
      // A client.
      const [deliverables, feedback, requests, updates, milestones] = await Promise.all([
        db.selectFrom("workspace_deliverables as d").innerJoin("workspace_projects as pr", "pr.id", "d.project_id").select(["d.id", "d.title", "d.current_version", "d.published_at", "d.project_id", "pr.name as project_name"]).orderBy("d.published_at", "desc").limit(20).execute(),
        db.selectFrom("workspace_deliverable_feedback").select(["deliverable_id", "version_no", "decision"]).where("decision", "!=", "comment").execute(),
        db.selectFrom("workspace_requests").select(["id", "title", "status", "kind", "created_at"]).where("status", "in", ["submitted", "under_review", "approved"]).orderBy("created_at", "desc").limit(10).execute(),
        db.selectFrom("workspace_updates as u").innerJoin("workspace_projects as pr", "pr.id", "u.project_id").select(["u.id", "u.title", "u.body", "u.published_at", "u.project_id", "pr.name as project_name"]).orderBy("u.published_at", "desc").limit(6).execute(),
        db.selectFrom("workspace_milestones").select(["id", "title", "due_on", "project_id"]).where("project_id", "in", ids.length ? ids : none).where("completed_at", "is", null).orderBy("due_on").limit(6).execute(),
      ]);
      const pending = deliverables.filter((d) => !feedback.some((f) => f.deliverable_id === d.id && f.version_no === d.current_version));
      return {
        kind: "client" as const,
        projects: projects.map((x) => ({ id: x.id, name: x.name, status: x.status, progressPct: x.progress_pct, dueOn: x.due_on })),
        latestDeliverables: deliverables.slice(0, 6).map((d) => ({ id: d.id, title: d.title, projectId: d.project_id, projectName: d.project_name, publishedAt: d.published_at })),
        pendingFeedback: pending.map((d) => ({ id: d.id, title: d.title, projectName: d.project_name })),
        openRequests: requests.map((r) => ({ id: r.id, title: r.title, status: r.status, kind: r.kind, createdAt: r.created_at })),
        recentUpdates: updates.map((u) => ({ id: u.id, title: u.title, body: u.body, publishedAt: u.published_at, projectId: u.project_id, projectName: u.project_name })),
        upcomingMilestones: milestones.map((m) => ({ id: m.id, title: m.title, dueOn: m.due_on, projectId: m.project_id })),
      };
    });
  }

  /** Who is looking: an AURIC admin, a project manager, a team member, or a client user (and which company). */
  async context(p: Principal) {
    const org = currentOrg();
    const row = (
      await sql<{ name: string; kind: string | null }>`
        select name, settings ->> 'workspaceKind' as kind from organizations where id = ${org}`.execute(systemDb())
    ).rows[0];
    if (!row) throw NotFound("workspace.org_not_found", "Organization not found.");
    const internal = row.kind === "internal";
    const role = internal ? (can(p, "manage:company") ? "admin" : can(p, "review:task") ? "manager" : "team") : "client";
    return { organizationId: org, organizationName: row.name, role, kind: internal ? "internal" : "client", isStaff: internal };
  }
}
