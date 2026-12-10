import type { PermissionDefinition } from "@workspace/workspace/shared/rbac.js";

/**
 * Every permission the Workspace contributes to Core RBAC (seeded on boot). The backend checks these on every
 * endpoint; row-level security then decides which rows the caller reaches (admins: every company; project
 * managers: the projects they manage; team members: their projects and their own tasks; clients: their company).
 * The UI only mirrors them.
 */
export const WORKSPACE_PERMISSIONS: PermissionDefinition[] = [
  // Projects
  { action: "read", resource: "project", description: "View projects (admins: all; managers and team: assigned; clients: their company's)." },
  { action: "create", resource: "project", description: "Create a project for a company." },
  { action: "update", resource: "project", description: "Edit a project, its status, progress and milestones." },
  { action: "manage_team", resource: "project", description: "Assign or remove team members on a project." },
  { action: "assign_manager", resource: "project", description: "Choose a project's project manager." },

  // Updates
  { action: "read", resource: "update", description: "Read project updates." },
  { action: "create", resource: "update", description: "Post an update on a project (internal by default)." },
  { action: "publish", resource: "update", description: "Make an update visible to the client." },

  // Tasks (internal only; clients never see tasks)
  { action: "read", resource: "task", description: "View tasks (managers: their projects; team members: their own)." },
  { action: "create", resource: "task", description: "Create and assign tasks on a project." },
  { action: "update", resource: "task", description: "Work on a task: start it, comment, attach work, submit it for review." },
  { action: "review", resource: "task", description: "Approve a submitted task or ask for a revision; edit or reassign tasks." },

  // Files
  { action: "read", resource: "project_file", description: "View and download project files (clients: only files shared with them)." },
  { action: "upload", resource: "project_file", description: "Upload files to a project." },
  { action: "share", resource: "project_file", description: "Share a project file with the client, or make it internal again." },

  // Deliverables
  { action: "read", resource: "deliverable", description: "View deliverables (clients: only published ones)." },
  { action: "manage", resource: "deliverable", description: "Create deliverables and add versions." },
  { action: "publish", resource: "deliverable", description: "Publish a deliverable to the client." },
  { action: "feedback", resource: "deliverable", description: "Comment on, approve or ask for changes to a published deliverable." },

  // Client requests
  { action: "read", resource: "request", description: "View client requests (clients: their company's)." },
  { action: "create", resource: "request", description: "Submit a request to AURIC." },
  { action: "review", resource: "request", description: "Review a client request: under review, approve, reject, convert to a task." },

  // Companies and their users (AURIC only)
  { action: "read", resource: "company", description: "View client companies." },
  { action: "manage", resource: "company", description: "Create and edit companies, and invite, deactivate or remove their users." },

  // Time tracking (AURIC only; clients never see time)
  { action: "track", resource: "time", description: "Track your own time on your projects and tasks (timer and manual entries)." },
  { action: "review", resource: "time", description: "See and correct the team's time on the projects you manage (admins: all)." },

  // Invoices
  { action: "read", resource: "invoice", description: "View invoices (clients: their company's sent and paid invoices)." },
  { action: "manage", resource: "invoice", description: "Create, edit, send, mark paid and void invoices, and bill tracked time." },

  // AURIC team (AURIC only)
  { action: "read", resource: "team", description: "View AURIC team members." },
  { action: "manage", resource: "team", description: "Invite, change the role of, deactivate or reactivate team members; manage invitations." },
];
