import { permKey, type RoleSeed } from "./rbac.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";

/**
 * The three Workspace roles. Roles are global in Core; assignments are per organization:
 *   workspace_admin, team_member -> held in the AURIC organization
 *   client_user                  -> held in the client's own company organization
 * Job titles (developer, designer, project manager...) are not roles; a person's work on a project is the
 * "responsibility" on their assignment.
 */
const all = WORKSPACE_PERMISSIONS.map(permKey);
const has = (...keys: string[]): string[] => {
  const known = new Set(all);
  for (const k of keys) if (!known.has(k)) throw new Error(`roles.ts references unknown workspace permission "${k}"`);
  return keys;
};

/** Permissions only AURIC staff may hold. A client role must never include any of these. */
export const INTERNAL_ONLY_PERMISSIONS: readonly string[] = has(
  "create:project",
  "update:project",
  "manage_team:project",
  "create:update",
  "publish:update",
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
    description: "Runs AURIC Workspace: companies, client users, the team, every project.",
    permissionKeys: [...all, ...CORE_ADMIN_KEYS],
  },
  {
    key: "team_member",
    audience: "internal",
    name: "Team Member",
    description: "Works on assigned projects: sees them and posts updates.",
    permissionKeys: [...has("read:project", "read:update", "create:update", "publish:update"), "read:organization"],
  },
  {
    key: "client_user",
    audience: "client",
    name: "Client",
    description: "Sees the company's projects, progress, team and client updates.",
    permissionKeys: [...has("read:project", "read:update"), "read:organization"],
  },
];

/** v1 roles retired by v2, and the v2 role their holders move to. */
export const RETIRED_ROLES: Record<string, string> = {
  project_manager: "team_member",
  client_admin: "client_user",
  client_member: "client_user",
};
