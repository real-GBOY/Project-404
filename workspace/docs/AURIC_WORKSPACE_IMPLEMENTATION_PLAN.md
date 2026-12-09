# AURIC Workspace: implementation plan (v3)

Branch: `feat/workspace-v3`, which branches from `feat/workspace-v2`. Nothing is pushed or deployed without
approval. Every schema change is an additive migration. No data is deleted.

## Milestone 1: roles and invitations

- Add the `project_manager` role (internal, held in the AURIC org) and stop `RETIRED_ROLES` from converting it.
- Take `publish:update` away from team members (finding S1).
- Add new permissions (each guarded endpoint names one):
  - `read`, `create`, `update` and `review` on `task`;
  - `read` and `upload` on `file`;
  - `read`, `manage`, `publish` and `feedback` on `deliverable`;
  - `read`, `create` and `review` on `request`.
- Invitations:
  - widen the role CHECK to allow `project_manager`;
  - store optional `project_ids` for PMs, applied when the invitation is accepted;
  - add `GET /workspace/invitations` (statuses: pending, accepted, expired, revoked);
  - add `POST /workspace/invitations/:id/revoke`;
  - keep `.../resend`;
  - send email through Core notifications when SMTP is configured, and say honestly when it was not sent.

## Milestone 2: projects and PM assignment

- Migration:
  - add `workspace_project_members.project_role` (`manager` | `member`) and a unique (project_id, user_id) index;
  - add `archived` to the project status CHECK;
  - add `workspace_is_manager()`;
  - add policies letting managers update their projects, milestones and team, and post updates.
- API:
  - `PUT /workspace/projects/:id/manager` sets the primary PM;
  - `POST /workspace/team/:userId/projects` assigns a PM to projects, or to all current projects;
  - project create accepts `managerId`.
- PMs see only their assigned projects (RLS). Future projects are not opened to them automatically.

## Milestone 3: tasks

- Tables: `workspace_tasks` and `workspace_task_comments` (kinds: comment, submission, review). Clients never see
  them (restrictive policy).
- Status flow:
  1. A task starts as `todo`.
  2. The assignee moves it to `in_progress`, then submits it, which sets `in_review`.
  3. The PM or admin approves it (`completed`) or asks for changes (`revision_needed`).
  4. After a revision, the assignee moves it back to `in_progress`.

  The server checks each transition against the caller's role.
- Assigning a task adds the assignee to the project team. Team members see only tasks assigned to them.
- Notifications: assigned, submitted, revision requested, approved.

## Milestone 4: files and deliverables

- `workspace_files`: visibility `internal` | `client`, optional task link, and a reference to a Core `files` row.
  - Upload is multipart through the API into Core storage.
  - Download streams through the API after an RLS-checked lookup.
  - Clients reach only `client` files.
- `workspace_deliverables` (draft, published, changes requested, approved), `workspace_deliverable_versions`
  (file or link) and `workspace_deliverable_feedback` (comment, approve, request changes).
  - Only admins and the project's managers publish.
  - Clients see published deliverables and give feedback.

## Milestone 5: client portal and requests

- `workspace_requests`:
  - kinds: new service, project, revision;
  - statuses: submitted, under review, approved, rejected, converted;
  - a client submits a request; the admin, or the PM for project requests, reviews it;
  - converting a request creates one task, and only when someone asks for it.
- Client screens: overview with latest deliverables, pending feedback and open requests; project detail with
  shared files, deliverables and feedback; requests; updates.

## Milestone 6: notifications and role-based UI

- A notifier helper over Core `NOTIFICATION_PROVIDER`. It writes in-app rows, adds email when SMTP is configured,
  and passes a link in `data`.
- Web:
  - navigation built from the server's role and permissions, with the four sidebars from the brief;
  - a notifications bell and page;
  - tasks, files, deliverables, invitations, requests and profile screens;
  - loading, empty and error states throughout.

## Milestone 7: tests and checks

- Backend HTTP tests:
  - invitations: PM, expired, revoked, duplicate;
  - access: PM assigned vs unrelated; team task isolation; client isolation from internal files and tasks;
  - flows: deliverable publish and feedback; requests; notifications.
- Database tests for the new policies.
- Typecheck, lint and build for both backend and web.
- A run in the browser with each role.

## Risks and decisions

- **One primary PM.** `lead_user_id` is the primary PM. Extra managers are possible through `project_role`, but
  the UI manages one primary PM, as the brief prefers.
- **Where Core file rows live.** They are in the AURIC org, so clients can never reach Core `/api/files`
  directly. Every download goes through Workspace's checks.
- **Email.** No SMTP is configured locally. Invitations return a copyable link and `emailSent: false`.
