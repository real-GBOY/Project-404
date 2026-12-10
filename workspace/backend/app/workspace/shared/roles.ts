import { permKey, type RoleSeed } from "./rbac.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";

/**
 * The four Workspace roles. Roles are global in Core; assignments are per organization:
 *   workspace_admin, project_manager, team_member -> held in the AURIC organization
 *   client_user                                   -> held in the client's own company organization
 * Job titles (developer, designer, video editor...) are not roles; a person's work on a project is the
 * "responsibility" on their assignment. A project manager reaches only the projects they manage
 * (project_role = 'manager' on the project team), never every project.
 */
const all = WORKSPACE_PERMISSIONS.map(permKey);
const has = (...keys: string[]): string[] => {
  const known = new Set(all);
  for (const k of keys) if (!known.has(k)) throw new Error(`roles.ts references unknown workspace permission "${k}"`);
  return keys;
};

/** Permissions only AURIC staff may hold. A client role must never include any of these. */
export const INTERNAL_ONLY_PERMISSIONS: readonly string[] = has(
  "track:time",
  "review:time",
  "manage:invoice",
  "create:project",
  "update:project",
  "manage_team:project",
  "assign_manager:project",
  "create:update",
  "publish:update",
  "read:task",
  "create:task",
  "update:task",
  "review:task",
  "upload:project_file",
  "share:project_file",
  "manage:deliverable",
  "publish:deliverable",
  "review:request",
  "read:company",
  "manage:company",
  "read:team",
  "manage:team",
);

/** Core permissions an administrator needs for organizations, members, roles and the audit log. */
const CORE_ADMIN_KEYS = [
  "read:role",
  "manage:role",
  "assign:role",
  "read:organization",
  "update:organization",
  "manage_members:organization",
  "read:audit_log",
];

export const WORKSPACE_ROLES: RoleSeed[] = [
  {
    key: "workspace_admin",
    audience: "internal",
    name: "AURIC Admin",
    description: "Runs AURIC Workspace: companies, client users, the team, invitations, every project.",
    permissionKeys: [...all, ...CORE_ADMIN_KEYS],
  },
  {
    key: "project_manager",
    audience: "internal",
    name: "Project Manager",
    description: "Runs the projects assigned to them: tasks, team, files, deliverables, client updates and requests.",
    permissionKeys: [
      ...has(
        "read:project",
        "update:project",
        "manage_team:project",
        "read:update",
        "create:update",
        "publish:update",
        "read:task",
        "create:task",
        "update:task",
        "review:task",
        "read:project_file",
        "upload:project_file",
        "share:project_file",
        "read:deliverable",
        "manage:deliverable",
        "publish:deliverable",
        "read:request",
        "review:request",
        "read:team",
        "track:time",
        "review:time",
      ),
      "read:organization",
    ],
  },
  {
    key: "team_member",
    audience: "internal",
    name: "Team Member",
    description: "Works on assigned tasks: sees their projects and files, updates and submits their tasks.",
    permissionKeys: [
      ...has("read:project", "read:update", "create:update", "read:task", "update:task", "read:project_file", "upload:project_file", "read:deliverable", "read:request", "track:time"),
      "read:organization",
    ],
  },
  {
    key: "client_user",
    audience: "client",
    name: "Client",
    description: "Follows the company's projects: progress, shared files, deliverables and feedback, requests.",
    permissionKeys: [
      ...has("read:project", "read:update", "read:project_file", "read:deliverable", "feedback:deliverable", "read:request", "create:request", "read:invoice"),
      "read:organization",
    ],
  },
];

export type StaffRoleKey = "workspace_admin" | "project_manager" | "team_member";
export const STAFF_ROLES: readonly StaffRoleKey[] = ["workspace_admin", "project_manager", "team_member"];

/** v1 roles retired by v2, and the role their holders move to. (`project_manager` came back in v3.) */
export const RETIRED_ROLES: Record<string, string> = {
  client_admin: "client_user",
  client_member: "client_user",
};
