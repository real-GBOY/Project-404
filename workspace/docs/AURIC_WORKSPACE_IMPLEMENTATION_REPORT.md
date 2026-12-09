# AURIC Workspace v3: implementation report

- **Branch and status:** `feat/workspace-v3` in `E:\Clients\Project 404`, from `feat/workspace-v2`. Nothing is
  committed, pushed or deployed. The changes are left in the working tree for review.
- **Scope of changes:** only `workspace/` was changed. Core, Mizan, Atlas and the repository's root files are
  untouched.
- **Related documents:**
  - [AURIC_WORKSPACE_AUDIT.md](AURIC_WORKSPACE_AUDIT.md) (what existed)
  - [AURIC_WORKSPACE_IMPLEMENTATION_PLAN.md](AURIC_WORKSPACE_IMPLEMENTATION_PLAN.md)
  - [AURIC_WORKSPACE_ARCHITECTURE.md](AURIC_WORKSPACE_ARCHITECTURE.md) (how it works)

## 1. Features implemented

- **Four roles:**
  - Admin, Project Manager, Team Member and Client.
  - Each role has its own server-enforced permissions and its own navigation, built from the role the server
    reports.
- **Project managers:**
  - choose a PM when creating a project, and change them later;
  - give a PM a list of projects, or every current project (future projects are never added automatically);
  - PMs reach and run only the projects they manage.
- **Invitations:**
  - the project manager role, with projects attached;
  - expiry from 1 to 30 days;
  - a list with statuses (pending, accepted, expired, revoked), plus revoke and resend;
  - an honest `emailSent` flag, with the email sent through Core notifications when SMTP is configured;
  - single-use acceptance that is safe under races.
- **Tasks:**
  - create, assign, edit, reassign and delete;
  - priority and deadline;
  - the flow to do → in progress → in review → revision needed or completed;
  - submissions, comments and attachments, with history kept as task activity;
  - the assignee joins the project team automatically.
- **Files:**
  - upload to a project or a task, always internal by default;
  - explicit sharing with the client, which can be undone;
  - permission-checked streaming downloads, with no public links.
- **Deliverables:**
  - draft, then versions (a project file, a new upload, or a link), then publish;
  - client feedback on each version: approve, ask for changes (with a reason), or comment;
  - the state comes from the client's latest decision.
- **Client requests:** submit, under review, approve or decline with a note, and convert to a task only when someone
  chooses to.
- **Notifications:**
  - in-app on assignment, submission, revision, approval, task comment, project assignment, published or new
    deliverable version, client feedback, new request and request review;
  - a bell with the unread count, and a notifications page.
- **Dashboards:**
  - Admin: new task, review, request and invitation counts;
  - Project manager: projects, reviews waiting and client requests;
  - Team member: tasks, late work and work in revision;
  - Client: deliverables waiting for review, latest deliverables, updates, requests and milestones.
- **New screens:**
  - Tasks and task detail;
  - Files & Deliverables, and deliverable detail;
  - Invitations;
  - Requests;
  - Notifications;
  - Profile, including sign out everywhere;
  - Settings, showing email status and roles;
  - Updates (client);
  - PM selection on projects, and project assignment on Work Team.

## 2. Existing features reused

- **Core:**
  - identity (passwords, JWT and refresh, logout-all);
  - organizations (tenancy);
  - RBAC (roles, permissions, guards);
  - audit logger;
  - FilesModule (storage, local or R2);
  - NotificationsModule (in-app and email outbox);
  - Kysely unit of work.
- **Workspace v2:**
  - companies and client users;
  - the invitation tokens and acceptance page;
  - deactivation;
  - projects, milestones and updates;
  - the RLS helpers;
  - the design system, `AppShell`, `Select`, the sun progress visual, and the test harness.

## 3. Files

**New (backend):**
- `app/workspace/api/work.controllers.ts`
- `app/workspace/tasks/tasks.service.ts`
- `app/workspace/files/files.service.ts`
- `app/workspace/files/deliverables.service.ts`
- `app/workspace/requests/requests.service.ts`
- `app/workspace/shared/access.ts`
- `app/workspace/shared/notifier.ts`
- `app/workspace/tests/v3.e2e.test.ts`
- `prisma/migrations/20260117100000_workspace_v3_pm_tasks_files/migration.sql`
- `prisma/schema/workspace-work.prisma`
- `.gitignore` (local upload storage)

**Modified (backend):**
- `api/controllers.ts`
- `clients/invitations.service.ts`
- `clients/people.service.ts`
- `db/schema.ts`
- `permissions.ts`
- `projects/overview.service.ts`
- `projects/projects.service.ts`
- `shared/ids.ts`
- `shared/roles.ts`
- `validation/schemas.ts`
- `workspace.module.ts`
- `tests/roles.test.ts`
- `tests/workflow.e2e.test.ts`
- `prisma/schema/workspace-companies.prisma`
- `prisma/schema/workspace-projects.prisma`

**New (web):**
- `internal/views/Tasks.tsx`
- `internal/views/Files.tsx` (files and deliverables)
- `internal/views/Requests.tsx`
- `internal/views/Account.tsx` (notifications, invitations, profile, settings)
- `internal/views/Dashboard.tsx`

**Modified (web):**
- `App.tsx`
- `client/ClientApp.tsx`
- `components/AppShell.tsx`
- `components/ui.tsx`
- `internal/InternalApp.tsx`
- `internal/kit.tsx`
- `internal/views/AdminOverview.tsx`
- `internal/views/People.tsx`
- `internal/views/Projects.tsx`
- `internal/views/Team.tsx`
- `lib/api.ts`
- `lib/types.ts`

**Docs:** the four `docs/AURIC_WORKSPACE_*.md` files.

## 4. Database migration

`20260117100000_workspace_v3_pm_tasks_files` is additive.

**New columns:**
- `workspace_project_members.project_role` (manager or member), with a unique (project_id, user_id);
- `workspace_invitations.project_ids`;
- `workspace_invitations.email_sent_at`.

**Widened CHECKs:**
- project status gains `archived`;
- invitation role gains `project_manager`.

**New SECURITY DEFINER helpers:** `workspace_is_manager`, `workspace_is_task_assignee`.

**New tables:** seven, each with RLS: tasks, task comments, files, deliverables, deliverable versions, deliverable
feedback and requests.

**Policies:** manager write policies on projects, the team and milestones.

**Data changes:** only two.
- Exact duplicate team rows are removed (the oldest is kept) so the unique index can be created.
- Each project with a v2 lead gets a manager row.

The migration was applied to the local development database `auric_workspace`. It applied cleanly, and the existing
data is intact.

## 5. API endpoints (new or changed)

| Method and path | Permission |
|---|---|
| `GET /workspace/dashboard` | read:project |
| `GET /workspace/updates` | read:update |
| `GET /workspace/settings` | manage:team |
| `GET /workspace/team` (now slim for PMs) | read:team |
| `POST /workspace/team` (PM role, `projectIds`, `expiresInDays`) | manage:team |
| `POST /workspace/team/:userId/projects` (`{projectIds}` or `{all:true}`) | assign_manager:project |
| `GET /workspace/team/invitations` | manage:team |
| `POST /workspace/team/invitations/:id/revoke` | manage:team |
| `POST /workspace/team/invitations/:id/resend` | manage:team |
| `PUT /workspace/projects/:id/manager` | assign_manager:project |
| `POST /workspace/projects` (`managerId`) | create:project |
| `GET /workspace/tasks` (`?projectId&mine&status`) | read:task |
| `GET /workspace/tasks/:id` | read:task |
| `POST /workspace/projects/:id/tasks` | create:task |
| `PATCH /workspace/tasks/:id` | review:task |
| `DELETE /workspace/tasks/:id` | review:task |
| `POST /workspace/tasks/:id/status` | update:task |
| `POST /workspace/tasks/:id/submit` | update:task |
| `POST /workspace/tasks/:id/comments` | update:task |
| `POST /workspace/tasks/:id/review` | review:task |
| `GET /workspace/files` | read:project_file |
| `POST /workspace/projects/:id/files` (multipart) | upload:project_file |
| `GET /workspace/files/:id/download` | read:project_file |
| `PATCH /workspace/files/:id` (visibility) | share:project_file |
| `DELETE /workspace/files/:id` | upload:project_file |
| `GET /workspace/deliverables` | read:deliverable |
| `GET /workspace/deliverables/:id` | read:deliverable |
| `POST /workspace/projects/:id/deliverables` | manage:deliverable |
| `POST /workspace/deliverables/:id/versions` | manage:deliverable |
| `POST /workspace/deliverables/:id/publish` | publish:deliverable |
| `POST /workspace/deliverables/:id/feedback` | feedback:deliverable |
| `GET /workspace/requests` | read:request |
| `POST /workspace/requests` | create:request |
| `POST /workspace/requests/:id/review` | review:request |
| `POST /workspace/requests/:id/convert` | review:request |

## 6. Security improvements

- **Fixed: team members could publish updates to clients.** `publish:update` is now held only by project managers
  and admins.
- **Prevented: a Core permission collision.** Workspace file permissions are `*:project_file`, so no Workspace role
  opens Core's `/api/files`. A test covers this.
- **Prevented: an owner bypass.** Workspace stores files with no Core owner. Core lets a file's owner read and
  delete it through `/api/files`, which would have survived losing project access; the HTTP tests found this and
  it is now covered.
- **Restrictive policies on every new table.** Clients cannot update or delete rows directly, and they never read
  tasks, task comments or internal files. A database test checks this as the restricted role.
- **Invitations:**
  - acceptance claims the invitation before activating the account, so it is single use even under a race;
  - revoke and expiry are visible;
  - the role always comes from the invitation;
  - an email that already has an account cannot be invited again.
- **Downloads:** they stream through the API with `attachment`, `nosniff` and `no-store`. There are no public links.
- **Web:** the app is keyed by user, so one person's screens never render with another person's session after
  switching accounts.

## 7. Test results

Backend: `npx vitest run` gives **41/41 passing** across 4 files. The tests run against real PostgreSQL 18 in a
throwaway database, as the restricted `NOBYPASSRLS` role.

- **`roles.test.ts` (8):**
  - four roles;
  - no internal permission for clients;
  - no Core key collision;
  - what team members and PMs may and may not do.
- **`isolation.integration.test.ts` (8, existing):** database isolation between companies.
- **`workflow.e2e.test.ts` (11, existing):** updated for the new rule that team members cannot share updates; it now
  asserts the refusal.
- **`v3.e2e.test.ts` (14, new), over HTTP:**
  - PM invitation with projects;
  - no role escalation;
  - revoke, expiry, resend and duplicates;
  - the PM's slim view of the team;
  - assign to all current projects, but not to future ones;
  - PM reassignment and loss of rights;
  - task creation only by managers;
  - team members see only their own tasks;
  - the full submit, revise and approve flow;
  - internal vs shared vs deliverable files, and download checks for clients, other clients and unrelated staff;
  - Core `/api/files` closed;
  - deliverable draft, publish and feedback across versions;
  - client isolation from tasks and comments, including in the database;
  - requests, review and convert;
  - notifications for each event;
  - every role's dashboard.

Browser (Chrome pane, local servers, local test accounts):
1. **Admin:** made a team member a PM and assigned them a project.
2. **PM:** saw only their projects; created and assigned a task; created a deliverable, added a link version and
   published it.
3. **Client:** saw the "ready for your review" banner and notifications; approved the deliverable with a comment;
   submitted a project request.
4. **Team member:** saw only their task; started it and submitted it; a Clients URL showed "not part of your
   workspace".
5. **PM again:** approved the task and converted the request into a task.
6. **Admin:** Invitations and Settings pages.

The phone layout was used throughout, including the new "More" menu.

Defects found and fixed during the run:
- the Core owner bypass (above);
- an empty "Next step" panel for an assignee while their task is in review;
- one stale request when switching accounts.

## 8. Build results

| Check | Backend | Web |
|---|---|---|
| Typecheck | clean | clean |
| Lint | clean | 0 errors; 22 `react-refresh` style warnings, of the same kind the app already had |
| Build | n/a (runs from source) | Vite builds; the bundle is 564 kB (176 kB gzip) |

The production bundle contains no development test accounts (checked).

## 9. Known limitations

- **Email:** SMTP is not configured on this machine. Invitations and notifications are in-app, and invitation links
  are copied by hand. The API and the Settings page say so.
- **Profile:** Core has no "change my password" endpoint for a signed-in user. Profile offers sign-out everywhere,
  and password reset needs email.
- **One primary PM per project in the UI.** The data model allows several managers, and `PUT /manager` sets the
  primary one.
- **No real-time push.** Notifications refresh every 60 s, and immediately after reading them.
- **No activity-log screen.** Audit entries are written for every write, and task activity shows a task's history.
- **Uploads go through the API** (up to 25 MB, Core's multipart limit). Core's presigned direct-to-storage flow is
  not used yet.
- **Large bundle.** The web bundle is over 500 kB and could be code-split.
- **Browser screenshots.** While the browser pane was hidden, the site's opening curtain animation paused, so
  screenshots show it. The page content underneath was verified as text.

## 10. Environment variables

The backend needs no new variables. These matter:

| Variable | Purpose |
|---|---|
| `AURIC_SMTP_URL`, `AURIC_MAIL_FROM` | turn email delivery on (invitations and notifications) |
| `AURIC_APP_URL` | the web app's address, used in invitation and email links |
| `AURIC_FILE_STORAGE_DRIVER` (`local` or `r2`), `AURIC_FILE_STORAGE_PATH`, R2 credentials | where uploaded files are stored |
| `AURIC_FILE_MAX_UPLOAD_BYTES` | maximum upload size |
| `AURIC_APP_DATABASE_URL`, `AURIC_SYSTEM_DATABASE_URL` | the restricted runtime roles (RLS is enforced only with these) |

## 11. Manual steps

1. Start the backend: `npm run dev` or `npm run serve` in `workspace/backend`. It applies the migration and seeds
   the four roles. Existing project leads become project managers of their projects.
2. Give real people the project manager role under Work Team, then assign their projects.
3. To send email, configure SMTP and restart the backend.
4. To deploy, a production database, secrets, CORS, HTTPS and a hosting target are still needed. Nothing has been
   deployed, and deploying needs your approval.
