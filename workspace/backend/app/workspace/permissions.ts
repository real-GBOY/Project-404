import type { PermissionDefinition } from "@workspace/workspace/shared/rbac.js";

/**
 * Every permission the Workspace domain contributes to Core RBAC, seeded by `AppSeedService` on boot so
 * `can(user, "<action>", "<resource>")` resolves. Backend authorization is the security boundary; the
 * client UI only mirrors it.
 *
 * Finance (project values, invoices, payments) is intentionally absent: it is a later module and will add
 * its own `finance` permissions without touching these.
 */
export const WORKSPACE_PERMISSIONS: PermissionDefinition[] = [
  // Projects and team
  { action: "read", resource: "project", description: "View a project, its phases, timeline and team." },
  { action: "create", resource: "project", description: "Create a project for a client." },
  { action: "update", resource: "project", description: "Edit a project's details, status and dates." },
  { action: "manage_team", resource: "project", description: "Assign or remove team members on a project." },

  // Tasks and milestones
  { action: "read", resource: "task", description: "View a project's client-visible tasks." },
  { action: "create", resource: "task", description: "Create tasks (including internal-only ones)." },
  { action: "update", resource: "task", description: "Edit, assign and complete tasks." },
  { action: "manage", resource: "milestone", description: "Create and edit phases and milestones." },
  { action: "read", resource: "milestone", description: "View phases and milestones." },

  // Requests
  { action: "read", resource: "request", description: "View requests and their history." },
  { action: "create", resource: "request", description: "Submit a request (revision, new task, extra service, support)." },
  { action: "update", resource: "request", description: "Assign owners and move a request through its statuses." },
  { action: "review", resource: "request", description: "Decide whether a request changes scope, and approve or decline out-of-scope work." },

  // Deliverables
  { action: "read", resource: "deliverable", description: "View published deliverables and their versions." },
  { action: "create", resource: "deliverable", description: "Create a deliverable and upload versions (draft until published)." },
  { action: "update", resource: "deliverable", description: "Edit a deliverable and add versions." },
  { action: "publish", resource: "deliverable", description: "Publish a deliverable to the client for review." },
  { action: "approve", resource: "deliverable", description: "Approve a deliverable or request changes (client side)." },

  // Client-facing updates and activity
  { action: "read", resource: "update", description: "Read published project updates." },
  { action: "create", resource: "update", description: "Write a project update (draft)." },
  { action: "publish", resource: "update", description: "Publish an update to the client." },
  { action: "read", resource: "activity", description: "View the project activity feed." },

  // Internal only (AURIC organization)
  { action: "read", resource: "client", description: "View the client registry." },
  { action: "create", resource: "client", description: "Onboard a client (creates its organization)." },
  { action: "update", resource: "client", description: "Edit a client record or pause/archive it." },
  { action: "read", resource: "directory", description: "View the cross-client project directory." },
  { action: "read", resource: "internal_note", description: "Read private internal notes." },
  { action: "create", resource: "internal_note", description: "Write private internal notes." },
  { action: "update", resource: "internal_note", description: "Edit or pin private internal notes." },
];
