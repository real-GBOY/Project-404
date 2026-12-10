import { sql } from "kysely";
import type { Principal } from "@core/http/principal.js";
import { NotFound } from "@core/kernel/errors.js";
import { workspaceDb } from "../db/executor.js";
import { can, systemDb } from "./support.js";

/*
 * Project-level access helpers. Every read here runs on the caller's row-level-security-scoped executor, so a project
 * the caller cannot reach simply "does not exist" (404, never a hint that it is there). Role checks are made on
 * permissions and on the project team, never on role names.
 */

/** An AURIC administrator: the only role allowed to choose project managers. */
export const isAdmin = (p: Principal): boolean => can(p, "assign_manager:project");

/** The project, if the caller can see it (admins: any; staff: their projects; clients: their company's). */
export async function visibleProject(projectId: string) {
  const project = await workspaceDb().selectFrom("workspace_projects").selectAll().where("id", "=", projectId).executeTakeFirst();
  if (!project) throw NotFound("workspace.project_not_found", "Project not found.");
  return project;
}

/** True when the caller manages this project (or is an admin). */
export async function managesProject(p: Principal, projectId: string): Promise<boolean> {
  if (isAdmin(p)) return true;
  const row = await workspaceDb()
    .selectFrom("workspace_project_members")
    .select("id")
    .where("project_id", "=", projectId)
    .where("user_id", "=", p.userId)
    .where("project_role", "=", "manager")
    .executeTakeFirst();
  return !!row;
}

/** The managers of a project (for notifications). Only called for projects the caller already reached. */
export async function managersOf(projectId: string): Promise<string[]> {
  const r = await sql<{ user_id: string }>`
    select m.user_id from workspace_project_members m join users u on u.id = m.user_id
     where m.project_id = ${projectId} and m.project_role = 'manager' and u.status = 'active'`.execute(systemDb());
  return r.rows.map((x) => x.user_id);
}

/** Everyone working on a project: its managers and team (for notifications). Only for projects already reached. */
export async function teamOf(projectId: string): Promise<string[]> {
  const r = await sql<{ user_id: string }>`
    select m.user_id from workspace_project_members m join users u on u.id = m.user_id
     where m.project_id = ${projectId} and u.status = 'active'`.execute(systemDb());
  return r.rows.map((x) => x.user_id);
}

/** Active client users of a company organization (for notifications about published work). */
export async function clientUsersOf(organizationId: string): Promise<string[]> {
  const r = await sql<{ user_id: string }>`
    select ur.user_id from user_roles ur
      join roles r on r.id = ur.role_id and r.key = 'client_user'
      join users u on u.id = ur.user_id and u.status = 'active'
     where ur.organization_id = ${organizationId}`.execute(systemDb());
  return r.rows.map((x) => x.user_id);
}

/** Active AURIC administrators (for notifications about new-service requests that belong to no project yet). */
export async function adminsOf(): Promise<string[]> {
  const r = await sql<{ user_id: string }>`
    select ur.user_id from user_roles ur
      join roles r on r.id = ur.role_id and r.key = 'workspace_admin'
      join organizations o on o.id = ur.organization_id and o.settings ->> 'workspaceKind' = 'internal'
      join users u on u.id = ur.user_id and u.status = 'active'`.execute(systemDb());
  return r.rows.map((x) => x.user_id);
}
