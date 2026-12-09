# AURIC Workspace: architecture (v3)

AURIC Workspace is AURIC's internal work platform and its clients' portal. It is one product on one backend, with
two experiences:
- the AURIC side, for admins, project managers and team members;
- the client portal.

It runs on AURIC Core as its own deployment, with its own process, port, PostgreSQL database, users and JWT secret.

## 1. Roles

| Role | Held in | What it is |
|---|---|---|
| `workspace_admin` (Admin) | AURIC org | Runs everything: clients, the team, invitations, every project, settings |
| `project_manager` (Project Manager) | AURIC org | Runs the projects they are assigned to manage, and only those |
| `team_member` (Team Member) | AURIC org | Any designer, editor, developer, writer, marketer or freelancer. Works on assigned tasks |
| `client_user` (Client) | the client company's org | Follows their company's projects, files, deliverables and requests |

A job title is not a role; on a project it is the `responsibility` text. Roles are Core RBAC roles. Permissions are
`action:resource` keys seeded on boot (`app/workspace/permissions.ts`, `shared/roles.ts`).

## 2. Permissions

| Area | Admin | Project Manager | Team Member | Client |
|---|---|---|---|---|
| Clients (companies), client users | manage | — | — | — |
| Team, roles, invitations, settings | manage | read the team (names, roles) | — | — |
| Create projects; choose project managers | yes | — | — | — |
| Edit project, progress, status, milestones, team | all projects | projects they manage | — | — |
| Tasks: create, assign, edit, review | all | projects they manage | — | — |
| Tasks: start, comment, attach, submit | all | their own tasks | their own tasks | never |
| Files: upload | all | their projects | their projects (internal only) | — |
| Files: share with client | all | projects they manage | — | read shared |
| Deliverables: create, version, publish | all | projects they manage | read | read published, give feedback |
| Updates: post internal / share with client | all | their projects / projects they manage | internal only | read shared |
| Client requests | review all | review on projects they manage | — | submit, follow |

Permission keys never reuse Core's own (`read:file`, `upload:file`, `delete:file`). Otherwise a Workspace role would
open Core's `/api/files` routes; the files permissions are `*:project_file`.

## 3. Enforcement: three layers

1. **RBAC on every endpoint.** Each route states `@RequirePermission(action, resource)` and Core's `PermissionGuard`
   checks it against the caller's roles in the active organization.
2. **Row-level security in PostgreSQL.** Every Workspace table has RLS enabled and forced. The application connects
   as a `NOBYPASSRLS` role.
   - `tenant_isolation`: a client session reaches only its company's organization.
   - `workspace_admin_access`: admins reach every company.
   - `workspace_manager_write`: managers write on projects they manage.
   - `workspace_assigned_staff`: team members read the projects they are on.
   - `workspace_assignee_*`: a member reaches their own tasks.
   - Restrictive `client_visibility`: clients never see tasks, task comments, internal files, internal updates or
     unpublished deliverables.
   - Restrictive `client_no_update` / `client_no_delete`: clients cannot change rows directly.
3. **Workflow rules in the services**:
   - only the assignee submits;
   - only a project's manager or an admin reviews, publishes or shares;
   - a PM cannot remove another manager;
   - a request is converted only on purpose.

   These checks use permissions and the project team, never role names.

A resource the caller cannot reach answers 404, not 403, so its existence does not leak.

## 4. Main entities

| Table | Tenant | Purpose |
|---|---|---|
| Core `organizations` | — | the AURIC org (`settings.workspaceKind='internal'`) and one org per client company |
| Core `users`, `organization_members`, `user_roles` | — | accounts, membership and role per org |
| `workspace_companies` | AURIC | the AURIC-side record of a client (contact details, private notes) |
| `workspace_invitations` | AURIC | invitations: token hash, role, target org, expiry, accepted, revoked, `project_ids`, `email_sent_at` |
| `workspace_projects` | company | project: status (planning, in progress, on hold, completed, archived), progress, dates, `lead_user_id` = primary PM |
| `workspace_project_members` | company | the project team: `project_role` manager or member; unique per (project, user) |
| `workspace_milestones`, `workspace_updates` | company | milestones; updates (`published_at` null = internal) |
| `workspace_tasks` | company | task: assignee, priority, deadline, status, `submitted_at`, `completed_at` |
| `workspace_task_comments` | company | comment, submission, approval, revision_request |
| `workspace_files` | company | a project file pointing to a Core `files` row; visibility internal, client or deliverable |
| `workspace_deliverables` | company | deliverable: `current_version`, published by and when |
| `workspace_deliverable_versions` | company | version N: a project file or a link, plus a note |
| `workspace_deliverable_feedback` | company | the client's comment, approved or changes_requested, per version |
| `workspace_requests` | company | client request: kind, status, review note, optional resulting task |
| Core `notifications` | per user | in-app notifications (`data.link` = where it leads) |
| Core `audit_logs` | per org | every write records an audit entry in the same transaction |

## 5. Authentication

Authentication is Core identity:
- Argon2id passwords;
- short-lived JWT access tokens with rotating refresh tokens;
- login into an active organization (staff into AURIC, clients into their company).

Deactivating someone disables the Core user and revokes every session. Core's own email-verification gate stays on,
and invited accounts are verified when they are provisioned.

## 6. Invitation flow

1. The admin invites someone:
   - Work Team → Invite: name, email, role, optional projects for a PM, expiry from 1 to 30 days (default 7);
   - or Clients → company → invite a client user.
2. The server creates a `pending` Core user with an unguessable password, a membership, and the role in the right
   organization. It then creates the invitation:
   - the token is 32 random bytes, and only its SHA-256 is stored;
   - the invitation is single use and has an expiry;
   - a newer invitation for the same person revokes the older one.
3. The link is emailed through Core notifications when `AURIC_SMTP_URL` is set. In every case the API returns it to
   the admin, and `emailSent` says honestly whether it was queued for email.
4. The invitee opens `#/invite/<token>` and chooses a password (12+ characters):
   - the server claims the invitation (one accept wins a race) and activates the account;
   - for a PM, it makes them manager of the invited projects.

   The role always comes from the invitation, never from the request.
5. The admin sees each invitation as pending, accepted, expired or revoked under Invitations, and can resend or
   revoke it there.

## 7. Project workflow

- The admin creates a project for a company and can choose its PM (`managerId`). The PM is `lead_user_id` plus a
  manager row on the team. Changing the PM later demotes the previous one to a member.
- The admin can give a PM projects explicitly, or every current project. Projects created later are never added
  automatically.
- A PM edits status, progress, details, milestones and the team on the projects they manage. They post updates and
  share them with the client.
- Archived is a status. Archived projects take no new tasks or files.

## 8. Task workflow

```
todo ──start──▶ in_progress ──submit (assignee, note)──▶ in_review
  ▲                  ▲                                     │
  │                  └──start──── revision_needed ◀──revise (manager, reason)
  └───(assignee may go back)                               │
                                       completed ◀──approve (manager)
```

- Creating or assigning a task puts the assignee on the project team as a member.
- A reviewer (the project's manager or an admin) can set any status, edit, reassign or delete a task, and reopen a
  completed one.
- Every move is audited. Submissions, approvals and revision requests are also task comments, so the task's
  activity is its history.
- Notifications go out when a task is assigned, submitted, sent back for revision, approved, or commented on.

## 9. Client workflow

The client portal has Overview, My Projects, Deliverables, Files, Requests, Updates and Profile:
- **Overview:** active projects, progress, the next milestone, deliverables waiting for the client's review, the
  latest deliverables, recent updates and open requests.
- **Deliverables:** published ones only. The client answers on the current version: approve, ask for changes (a
  reason is required), or comment. A new version resets the state to "awaiting feedback".
- **Requests:** a new service, something on a project, or a revision.
  - Statuses: submitted, under review, approved, declined, converted.
  - The PM reviews project requests; an admin reviews new-service requests.
  - "Convert to task" creates one internal task, and only when someone presses it.

## 10. File visibility

- **Internal (default):** AURIC staff on the project only. This includes task attachments.
- **Client:** explicitly shared by the project's manager or an admin, and reversible.
- **Deliverable:** the file of a deliverable version. The client sees it only once that deliverable is published.

Bytes live in Core file storage (local disk or Cloudflare R2), always under the AURIC organization and with no Core
owner. Every download:
1. reads the `workspace_files` row under the caller's RLS (a file they may not see does not exist);
2. streams the bytes through the API with `Content-Disposition: attachment`, `nosniff` and `no-store`.

There are no public links, and Core's own `/api/files` routes are closed to Workspace roles (tested).

## 11. Notifications

Workspace events go to Core's `NOTIFICATION_PROVIDER` through `shared/notifier.ts`:
- an in-app notification always, plus email when SMTP is configured;
- written after the action commits, and never fails the action;
- recipients are only people the action concerns.

The web shows a bell with the unread count (refreshed every minute) and a notifications page. Opening a
notification follows its `data.link`.
