import type { PermissionDefinition } from "@workspace/workspace/shared/rbac.js";

/**
 * Every permission the Workspace contributes to Core RBAC (seeded on boot). The backend checks these on every
 * endpoint; row-level security then decides which rows the caller reaches. The UI only mirrors them.
 */
export const WORKSPACE_PERMISSIONS: PermissionDefinition[] = [
  // Projects
  { action: "read", resource: "project", description: "View projects (admins: all; team: assigned; clients: their company's)." },
  { action: "create", resource: "project", description: "Create a project for a company." },
  { action: "update", resource: "project", description: "Edit a project, its status, progress and milestones." },
  { action: "manage_team", resource: "project", description: "Assign or remove team members on a project." },

  // Updates
  { action: "read", resource: "update", description: "Read project updates." },
  { action: "create", resource: "update", description: "Post an update on a project (internal by default)." },
  { action: "publish", resource: "update", description: "Make an update visible to the client." },

  // Companies and their users (AURIC only)
  { action: "read", resource: "company", description: "View client companies." },
  { action: "manage", resource: "company", description: "Create and edit companies, and invite, deactivate or remove their users." },

  // AURIC team (AURIC only)
  { action: "read", resource: "team", description: "View AURIC team members." },
  { action: "manage", resource: "team", description: "Invite, change the role of, deactivate or reactivate team members." },
];
