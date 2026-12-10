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
import { camel, can, namesFor, slugify, systemDb } from "../shared/support.js";
import { Notifier } from "../shared/notifier.js";

export type ProjectStatus = "planning" | "in_progress" | "on_hold" | "completed" | "archived";
type Kind = "video" | "design" | "content" | "website" | "app" | "system" | "strategy" | "other";

export interface ProjectInput {
  companyId: string;
  name: string;
  description?: string;
  overview?: string;
  kind?: Kind;
  status?: ProjectStatus;
  progressPct?: number;
  startOn?: string | null;
  dueOn?: string | null;
  managerId?: string | null;
}

/**
 * Projects, their team, milestones and updates. One service for every audience; row-level security decides what
 * each caller reaches: an AURIC admin every company's projects, a team member the projects they are assigned to,
 * a client user their own company's. Writes are admin-only except posting updates.
 *
 * Projects live in their company's Core organization. An admin works from the AURIC organization, so the company
 * is named explicitly on create and every row keeps its company's organization id.
 */
@Injectable()
export class ProjectsService {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    private readonly notifier: Notifier,
  ) {}

  // ── Reads ──────────────────────────────────────────────────────────────────

  async list() {
    return readInTenant(async () => {
      const db = workspaceDb();
      const projects = await db.selectFrom("workspace_projects").selectAll().orderBy("status").orderBy("due_on").execute();
      if (!projects.length) return [];
      const ids = projects.map((p) => p.id);
      const [team, milestones, companies] = await Promise.all([
        db.selectFrom("workspace_project_members").select(["project_id", "user_id", "responsibility", "project_role"]).where("project_id", "in", ids).execute(),
        db.selectFrom("workspace_milestones").select(["project_id", "title", "due_on", "completed_at"]).where("project_id", "in", ids).orderBy("due_on").execute(),
        this.companyNames(projects.map((p) => p.organization_id)),
      ]);
      const names = await namesFor([...team.map((t) => t.user_id), ...projects.map((p) => p.lead_user_id)]);
      return projects.map((p) => {
        const ms = milestones.filter((m) => m.project_id === p.id);
        const next = ms.find((m) => !m.completed_at);
        return {
          ...camel(p),
          companyName: companies.get(p.organization_id) ?? null,
          manager: p.lead_user_id ? { userId: p.lead_user_id, name: names.get(p.lead_user_id)?.name ?? "Project manager" } : null,
          team: team.filter((t) => t.project_id === p.id).map((t) => ({ userId: t.user_id, name: names.get(t.user_id)?.name ?? "Team member", responsibility: t.responsibility, projectRole: t.project_role })),
          milestones: { total: ms.length, done: ms.filter((m) => m.completed_at).length, next: next ? { title: next.title, dueOn: next.due_on } : null },
        };
      });
    });
  }

  async get(id: string, p: Principal) {
    return readInTenant(async () => {
      const db = workspaceDb();
      const project = await db.selectFrom("workspace_projects").selectAll().where("id", "=", id).executeTakeFirst();
      if (!project) throw NotFound("workspace.project_not_found", "Project not found.");
      const [team, milestones, updates, companies] = await Promise.all([
        db.selectFrom("workspace_project_members").selectAll().where("project_id", "=", id).orderBy("created_at").execute(),
        db.selectFrom("workspace_milestones").selectAll().where("project_id", "=", id).orderBy("due_on").execute(),
        db.selectFrom("workspace_updates").selectAll().where("project_id", "=", id).orderBy("created_at", "desc").limit(50).execute(),
        this.companyNames([project.organization_id]),
      ]);
      const names = await namesFor([...team.map((t) => t.user_id), ...updates.map((u) => u.author_id), project.lead_user_id]);
      const staffView = can(p, "create:update");
      return {
        ...camel(project),
        companyName: companies.get(project.organization_id) ?? null,
        manager: project.lead_user_id ? { userId: project.lead_user_id, name: names.get(project.lead_user_id)?.name ?? "Project manager" } : null,
        canManage: staffView && (can(p, "assign_manager:project") || team.some((t) => t.user_id === p.userId && t.project_role === "manager")),
        team: team.map((t) => ({ userId: t.user_id, name: names.get(t.user_id)?.name ?? "Team member", ...(staffView ? { email: names.get(t.user_id)?.email, projectRole: t.project_role } : {}), responsibility: t.responsibility })),
        milestones: milestones.map(camel),
        updates: updates.map((u) => ({ ...camel(u), authorName: names.get(u.author_id)?.name ?? "AURIC", visibleToClient: u.published_at != null })),
      };
    });
  }

  /** Recent updates across the caller's projects (clients: shared ones only, by row-level security). */
  async listUpdates() {
    return readInTenant(async () => {
      const rows = await workspaceDb()
        .selectFrom("workspace_updates as u")
        .innerJoin("workspace_projects as p", "p.id", "u.project_id")
        .select(["u.id", "u.project_id", "u.title", "u.body", "u.author_id", "u.published_at", "u.created_at", "p.name as project_name"])
        .orderBy("u.created_at", "desc")
        .limit(100)
        .execute();
      const names = await namesFor(rows.map((r) => r.author_id));
      return rows.map((u) => ({ ...camel(u), authorName: names.get(u.author_id)?.name ?? "AURIC", visibleToClient: u.published_at != null }));
    });
  }

  // ── Projects ───────────────────────────────────────────────────────────────

  async create(input: ProjectInput, actorId: string) {
    const org = await this.companyOrg(input.companyId);
    const slug = slugify(input.name);
    if (input.managerId) await this.requireManagerCandidate(input.managerId);
    const created = await this.uow.transaction(async () => {
      const dupe = await workspaceDb().selectFrom("workspace_projects").select("id").where("organization_id", "=", org).where("slug", "=", slug).executeTakeFirst();
      if (dupe) throw Conflict("workspace.project_exists", "This company already has a project with that name.");
      const row = await workspaceDb()
        .insertInto("workspace_projects")
        .values({
          id: workspaceId("wpr"),
          organization_id: org,
          name: input.name,
          slug,
          kind: input.kind ?? "other",
          description: input.description ?? "",
          overview: input.overview ?? "",
          status: input.status ?? "planning",
          progress_pct: input.progressPct ?? 0,
          start_on: input.startOn ?? null,
          due_on: input.dueOn ?? null,
          lead_user_id: input.managerId ?? null,
          created_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      if (input.managerId) await this.upsertManager(row.id, row.organization_id, input.managerId, actorId);
      await this.audit.record({ actorId, action: "workspace.project.created", resourceType: "workspace_project", resourceId: row.id, after: row });
      return row;
    });
    if (input.managerId) {
      await this.notifier.notify([input.managerId], { type: "workspace.project.assigned", title: "New project assigned", body: `You are the project manager of "${created.name}".`, link: `#/projects/${created.id}` }, actorId);
    }
    return camel(created);
  }

  /**
   * Set (or clear) a project's primary project manager. The new manager joins the team as a manager; the previous
   * one stays on the team as a member. Admins only (assign_manager:project).
   */
  async setManager(projectId: string, managerId: string | null, actorId: string) {
    if (managerId) await this.requireManagerCandidate(managerId);
    const p = await this.uow.transaction(async () => {
      const before = await this.require(projectId);
      if (before.lead_user_id && before.lead_user_id !== managerId) {
        await workspaceDb().updateTable("workspace_project_members").set({ project_role: "member" }).where("project_id", "=", projectId).where("user_id", "=", before.lead_user_id).execute();
      }
      if (managerId) await this.upsertManager(projectId, before.organization_id, managerId, actorId);
      const after = await workspaceDb().updateTable("workspace_projects").set({ lead_user_id: managerId }).where("id", "=", projectId).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.project.manager_set", resourceType: "workspace_project", resourceId: projectId, before: { managerId: before.lead_user_id }, after: { managerId } });
      return after;
    });
    if (managerId) {
      await this.notifier.notify([managerId], { type: "workspace.project.assigned", title: "New project assigned", body: `You are the project manager of "${p.name}".`, link: `#/projects/${p.id}` }, actorId);
    }
    return { projectId, managerId };
  }

  async update(id: string, patch: Partial<Omit<ProjectInput, "companyId">>, actorId: string) {
    return this.uow.transaction(async () => {
      const before = await this.require(id);
      const set: Record<string, unknown> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.description !== undefined) set.description = patch.description;
      if (patch.overview !== undefined) set.overview = patch.overview;
      if (patch.kind !== undefined) set.kind = patch.kind;
      if (patch.status !== undefined) set.status = patch.status;
      if (patch.progressPct !== undefined) set.progress_pct = patch.progressPct;
      if (patch.startOn !== undefined) set.start_on = patch.startOn;
      if (patch.dueOn !== undefined) set.due_on = patch.dueOn;
      // A completed project is 100%; marking 100% does not complete it by itself.
      if (patch.status === "completed" && patch.progressPct === undefined) set.progress_pct = 100;
      const after = await workspaceDb().updateTable("workspace_projects").set(set as never).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.project.updated", resourceType: "workspace_project", resourceId: id, before, after });
      return camel(after);
    });
  }

  // ── Team ───────────────────────────────────────────────────────────────────

  async assign(projectId: string, userId: string, responsibility: string, actorId: string) {
    await this.requireActiveStaff(userId);
    const result = await this.uow.transaction(async () => {
      const p = await this.require(projectId);
      const exists = await workspaceDb().selectFrom("workspace_project_members").select(["id", "project_role"]).where("project_id", "=", projectId).where("user_id", "=", userId).executeTakeFirst();
      if (exists) {
        await workspaceDb().updateTable("workspace_project_members").set({ responsibility }).where("id", "=", exists.id).execute();
      } else {
        await workspaceDb()
          .insertInto("workspace_project_members")
          .values({ id: workspaceId("wpm"), organization_id: p.organization_id, project_id: projectId, user_id: userId, responsibility, added_by: actorId })
          .execute();
      }
      await this.audit.record({ actorId, action: "workspace.project.member_assigned", resourceType: "workspace_project", resourceId: projectId, after: { userId, responsibility } });
      return { userId, responsibility, added: !exists, projectName: p.name };
    });
    if (result.added) {
      await this.notifier.notify([userId], { type: "workspace.project.assigned", title: "Added to a project", body: `You were added to "${result.projectName}" as ${responsibility}.`, link: `#/projects/${projectId}` }, actorId);
    }
    return { userId, responsibility };
  }

  async unassign(projectId: string, userId: string, p: Principal) {
    const actorId = p.userId;
    await this.uow.transaction(async () => {
      const row = await workspaceDb().selectFrom("workspace_project_members").select("project_role").where("project_id", "=", projectId).where("user_id", "=", userId).executeTakeFirst();
      if (row?.project_role === "manager" && !can(p, "assign_manager:project")) throw Forbidden("workspace.cannot_remove_manager", "Only an administrator can remove a project manager.");
      const r = await workspaceDb().deleteFrom("workspace_project_members").where("project_id", "=", projectId).where("user_id", "=", userId).executeTakeFirst();
      if (Number(r.numDeletedRows) === 0) throw NotFound("workspace.member_not_found", "That person is not on this project.");
      await this.audit.record({ actorId, action: "workspace.project.member_removed", resourceType: "workspace_project", resourceId: projectId, after: { userId } });
    });
  }

  // ── Milestones ─────────────────────────────────────────────────────────────

  async addMilestone(projectId: string, input: { title: string; dueOn: string }, actorId: string) {
    return this.uow.transaction(async () => {
      const p = await this.require(projectId);
      const m = await workspaceDb()
        .insertInto("workspace_milestones")
        .values({ id: workspaceId("wms"), organization_id: p.organization_id, project_id: projectId, title: input.title, due_on: input.dueOn })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.milestone.created", resourceType: "workspace_milestone", resourceId: m.id, after: m });
      return camel(m);
    });
  }

  async updateMilestone(id: string, patch: { title?: string; dueOn?: string; done?: boolean }, actorId: string) {
    return this.uow.transaction(async () => {
      const set: Record<string, unknown> = {};
      if (patch.title !== undefined) set.title = patch.title;
      if (patch.dueOn !== undefined) set.due_on = patch.dueOn;
      if (patch.done !== undefined) set.completed_at = patch.done ? new Date() : null;
      const m = await workspaceDb().updateTable("workspace_milestones").set(set as never).where("id", "=", id).returningAll().executeTakeFirst();
      if (!m) throw NotFound("workspace.milestone_not_found", "Milestone not found.");
      await this.audit.record({ actorId, action: "workspace.milestone.updated", resourceType: "workspace_milestone", resourceId: id, after: m });
      return camel(m);
    });
  }

  async removeMilestone(id: string, actorId: string) {
    await this.uow.transaction(async () => {
      const r = await workspaceDb().deleteFrom("workspace_milestones").where("id", "=", id).executeTakeFirst();
      if (Number(r.numDeletedRows) === 0) throw NotFound("workspace.milestone_not_found", "Milestone not found.");
      await this.audit.record({ actorId, action: "workspace.milestone.deleted", resourceType: "workspace_milestone", resourceId: id });
    });
  }

  // ── Updates ────────────────────────────────────────────────────────────────

  /** Post an update. Internal unless `visibleToClient` (which needs publish:update). Team members: assigned projects only (RLS). */
  async postUpdate(projectId: string, input: { title: string; body: string; visibleToClient: boolean }, p: Principal) {
    if (input.visibleToClient && !can(p, "publish:update")) throw ValidationError("workspace.cannot_publish", "You cannot share updates with the client.");
    return this.uow.transaction(async () => {
      const project = await this.require(projectId);
      const now = new Date();
      const u = await workspaceDb()
        .insertInto("workspace_updates")
        .values({
          id: workspaceId("wup"),
          organization_id: project.organization_id,
          project_id: projectId,
          title: input.title,
          body: input.body,
          author_id: p.userId,
          published_at: input.visibleToClient ? now : null,
          published_by: input.visibleToClient ? p.userId : null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.update.posted", resourceType: "workspace_update", resourceId: u.id, after: { visibleToClient: input.visibleToClient } });
      return { ...camel(u), visibleToClient: input.visibleToClient };
    });
  }

  /**
   * Share an internal update with the client. Needs publish:update; row-level security limits it to admins and the
   * project's manager. Publishing twice is a no-op that returns the update as it is.
   */
  async publishUpdate(updateId: string, p: Principal) {
    if (!can(p, "publish:update")) throw Forbidden("workspace.cannot_publish", "You cannot share updates with the client.");
    return this.uow.transaction(async () => {
      const db = workspaceDb();
      const existing = await db.selectFrom("workspace_updates").selectAll().where("id", "=", updateId).executeTakeFirst();
      if (!existing) throw NotFound("workspace.update_not_found", "Update not found.");
      if (existing.published_at) return { ...camel(existing), visibleToClient: true };
      const now = new Date();
      const u = await db
        .updateTable("workspace_updates")
        .set({ published_at: now, published_by: p.userId, updated_at: now })
        .where("id", "=", updateId)
        .returningAll()
        .executeTakeFirst();
      if (!u) throw Forbidden("workspace.cannot_publish", "Only the project manager or an administrator can share this update.");
      await this.audit.record({ actorId: p.userId, action: "workspace.update.published", resourceType: "workspace_update", resourceId: u.id, after: { visibleToClient: true } });
      return { ...camel(u), visibleToClient: true };
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async require(id: string) {
    const p = await workspaceDb().selectFrom("workspace_projects").selectAll().where("id", "=", id).executeTakeFirst();
    if (!p) throw NotFound("workspace.project_not_found", "Project not found.");
    return p;
  }

  /** The Core organization of a company AURIC manages (the caller works in the AURIC organization). */
  private async companyOrg(companyId: string) {
    const c = await readInTenant(() => workspaceDb().selectFrom("workspace_companies").select("client_organization_id").where("id", "=", companyId).executeTakeFirst());
    if (!c) throw ValidationError("workspace.company_not_found", "Choose a company for the project.");
    return c.client_organization_id;
  }

  /** Company names for organizations the caller already reached through a row-level-security-filtered query. */
  private async companyNames(orgIds: string[]) {
    const unique = [...new Set(orgIds)];
    const r = await sql<{ id: string; name: string }>`select id, name from organizations where id = any(${unique})`.execute(systemDb());
    return new Map(r.rows.map((o) => [o.id, o.name]));
  }

  /** A manager row on the project team (insert, or promote an existing member). */
  private async upsertManager(projectId: string, organizationId: string, userId: string, actorId: string) {
    await workspaceDb()
      .insertInto("workspace_project_members")
      .values({ id: workspaceId("wpm"), organization_id: organizationId, project_id: projectId, user_id: userId, responsibility: "Project manager", project_role: "manager", added_by: actorId })
      .onConflict((oc) => oc.columns(["project_id", "user_id"]).doUpdateSet({ project_role: "manager" }))
      .execute();
  }

  /** A project manager must be an active AURIC staff member holding the project_manager (or admin) role. */
  private async requireManagerCandidate(userId: string) {
    const r = await sql<{ ok: boolean }>`
      select exists(
        select 1 from user_roles ur
          join roles r on r.id = ur.role_id
          join organizations o on o.id = ur.organization_id
          join users u on u.id = ur.user_id
         where ur.user_id = ${userId} and r.key in ('project_manager', 'workspace_admin')
           and o.settings ->> 'workspaceKind' = 'internal' and u.status in ('active', 'pending')
      ) as ok`.execute(systemDb());
    if (r.rows[0]?.ok !== true) throw ValidationError("workspace.not_project_manager", "Choose someone with the project manager role.");
  }

  /** Only AURIC staff (members of the internal organization, not deactivated) can be put on a project. */
  private async requireActiveStaff(userId: string) {
    const ok = await (async () => {
      const r = await sql<{ ok: boolean }>`
        select exists(
          select 1 from organization_members m
            join organizations o on o.id = m.organization_id
            join users u on u.id = m.user_id
           where m.user_id = ${userId} and o.settings ->> 'workspaceKind' = 'internal' and u.status in ('active', 'pending')
        ) as ok`.execute(systemDb());
      return r.rows[0]?.ok === true;
    })();
    if (!ok) throw ValidationError("workspace.not_staff", "Only AURIC team members can be assigned to a project.");
  }
}
