import { permKey, type RoleSeed } from "./rbac.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";

/**
 * Global roles Workspace seeds into Core RBAC. Roles are global; only `user_roles` assignments are
 * tenant-scoped, so "project manager in client A, nothing in client B" is expressed by assigning the role
 * in client A's organization only. Domain code never branches on a role key, only on permissions.
 *
 *   internal  -> AURIC staff, held in the AURIC organization and in each client organization they are
 *                explicitly added to
 *   client    -> people at a client company, held only in that company's organization
 */
const all = WORKSPACE_PERMISSIONS.map(permKey);
const has = (...keys: string[]): string[] => {
  const known = new Set(all);
  for (const k of keys) {
    if (!known.has(k)) throw new Error(`roles.ts references unknown workspace permission "${k}"`);
  }
  return keys;
};

/** Permissions that only AURIC staff may ever hold. Client roles must never include any of these. */
export const INTERNAL_ONLY_PERMISSIONS: readonly string[] = has(
  "create:project",
  "update:project",
  "manage_team:project",
  "create:task",
  "update:task",
  "manage:milestone",
  "update:request",
  "review:request",
  "create:deliverable",
  "update:deliverable",
  "publish:deliverable",
  "create:update",
  "publish:update",
  "read:client",
  "create:client",
  "update:client",
  "read:directory",
  "read:internal_note",
  "create:internal_note",
  "update:internal_note",
);

/** Core permissions an organization administrator needs for settings and members. */
const CORE_ADMIN_KEYS = [
  "read:role",
  "manage:role",
  "assign:role",
  "read:organization",
  "update:organization",
  "manage_members:organization",
  "read:audit_log",
  "upload:file",
  "read:file",
  "delete:file",
];

/** Core messaging gates. Membership of a conversation is what actually opens it. */
const MESSAGING_KEYS = ["read:conversation", "create:conversation", "send:message", "upload:file", "read:file"];
const MESSAGING_MODERATION = "moderate:message";

/** What a client can see and do: everything client-visible, plus submitting requests. */
const CLIENT_READ = has(
  "read:project",
  "read:task",
  "read:milestone",
  "read:request",
  "create:request",
  "read:deliverable",
  "read:update",
  "read:activity",
);

export const WORKSPACE_ROLES: RoleSeed[] = [
  {
    key: "workspace_admin",
    audience: "internal",
    name: "Workspace Administrator",
    description: "AURIC leadership: every Workspace permission, plus members, roles and the audit log.",
    permissionKeys: [...all, ...CORE_ADMIN_KEYS, ...MESSAGING_KEYS, MESSAGING_MODERATION],
  },
  {
    key: "project_manager",
    audience: "internal",
    name: "Project Manager",
    description: "Runs projects end to end: team, plan, requests and scope decisions, deliverables, updates, internal notes.",
    permissionKeys: [
      ...has(
        "read:project",
        "create:project",
        "update:project",
        "manage_team:project",
        "read:task",
        "create:task",
        "update:task",
        "read:milestone",
        "manage:milestone",
        "read:request",
        "create:request",
        "update:request",
        "review:request",
        "read:deliverable",
        "create:deliverable",
        "update:deliverable",
        "publish:deliverable",
        "read:update",
        "create:update",
        "publish:update",
        "read:activity",
        "read:client",
        "read:directory",
        "read:internal_note",
        "create:internal_note",
        "update:internal_note",
      ),
      "read:organization",
      ...MESSAGING_KEYS,
      MESSAGING_MODERATION,
    ],
  },
  {
    key: "team_member",
    audience: "internal",
    name: "Team Member",
    description:
      "Does the work: sees assigned projects, updates tasks, adds deliverable versions, writes internal notes. Cannot publish or decide scope.",
    permissionKeys: [
      ...has(
        "read:project",
        "read:task",
        "update:task",
        "read:milestone",
        "read:request",
        "update:request",
        "read:deliverable",
        "create:deliverable",
        "update:deliverable",
        "read:update",
        "create:update",
        "read:activity",
        "read:internal_note",
        "create:internal_note",
      ),
      "read:organization",
      ...MESSAGING_KEYS,
    ],
  },
  {
    key: "client_admin",
    audience: "client",
    name: "Client Administrator",
    description:
      "The client's lead contact: sees their projects, submits requests, approves deliverables and invites colleagues.",
    permissionKeys: [
      ...CLIENT_READ,
      ...has("approve:deliverable"),
      "read:organization",
      "manage_members:organization",
      ...MESSAGING_KEYS,
    ],
  },
  {
    key: "client_member",
    audience: "client",
    name: "Client Member",
    description:
      "A colleague at the client: sees their projects, submits requests and joins conversations. Cannot approve deliverables.",
    permissionKeys: [...CLIENT_READ, "read:organization", ...MESSAGING_KEYS],
  },
];
