# AURIC Workspace: codebase audit

Audited on 7 Dec 2026, on branch `feat/workspace-v2` (commit `aeaed7d`), in `E:\Clients\Project 404\workspace`.
Work continues on `feat/workspace-v3`, which branches from it. No secret values appear in this report.

## 1. Executive summary

AURIC Workspace is a real, working application. It is not a mockup. It is built on AURIC Core with the same
structure as Atlas and Mizan: a NestJS (Fastify) backend imports Core's source, keeps its own PostgreSQL database,
and enforces row-level security. A React + Vite web client sits on top.

The current version (v2) deliberately cut the product down. It has:
- three roles;
- companies;
- projects with progress, milestones and updates;
- staff and client invitations by link.

It does **not** have tasks, files, deliverables, client requests, a project manager role or notifications. v2's
migration dropped the tables v1 had for most of these.

The new brief asks for four roles and a project-centred task, file and deliverable workflow. The foundation fits
that well:
- Core identity, RBAC, tenancy, audit, file storage and notifications are all present and reusable.
- The RLS pattern (admins across companies, assigned staff per project, clients per organization) extends
  naturally to the new tables.

The work is therefore **additive**. The plan:
- add one role (project manager) and project-level manager assignment;
- add new tables with RLS for tasks, task comments, files, deliverables (with versions and feedback), and client
  requests;
- add invitation management (list, statuses, revoke, project assignment, email when configured);
- wire Core notifications;
- give the web client role-specific navigation.

Nothing that works today needs replacing.

## 2. Current architecture

| Layer | Technology | Notes |
|---|---|---|
| Runtime | Node 22+ / 24, ESM, TypeScript (`tsc --noEmit` clean) | backend runs through `@swc-node/register` |
| Backend | NestJS 11 on Fastify; Core imported as `@core/*` from `../../core` | no dependencies of its own; uses the repo-root `node_modules` (documented, avoids a dual-package hazard) |
| Database | PostgreSQL 18; Prisma migrations (SQL is authoritative); Kysely for queries | the Prisma models only drive type generation into `app/workspace/db/schema.ts` |
| Tenancy | Core organizations. AURIC = one internal org (`settings.workspaceKind = 'internal'`); each client company = its own org | RLS on `app.organization_id` and `app.user_id`; three DB roles (owner, `NOBYPASSRLS` app, `BYPASSRLS` system) |
| Auth | Core identity: Argon2id, JWT access tokens + rotating refresh tokens, login with an active organization | the access token carries the org; permissions are resolved per org |
| Authorization | Core RBAC (`action:resource` permissions, global roles, per-org assignments), `@RequirePermission` + `PermissionGuard` on every endpoint | backed up by RLS in the database |
| Validation | Zod via Core's `ZodBody` pipe | |
| Audit | Core `AUDIT_LOGGER`, written inside each use case's transaction | |
| Files | Core `FilesModule` (local disk or Cloudflare R2, presigned or buffer upload) | **imported in `AppModule` but unused by Workspace** |
| Notifications | Core `NotificationsModule` (in-app + email through the outbox; JSON transport when SMTP is unset) | **imported but unused by Workspace** |
| Web | React 18, Vite 8, Tailwind 3, framer-motion, GSAP; hash routing; one `AppShell` for every audience | design tokens and components follow the AURIC website |
| Tests | Vitest against a throwaway `auric_workspace_test` database, run as the restricted app role | 24 tests pass (roles, DB isolation, HTTP workflows) |
| Deployment | none configured; `scripts/build.mjs` builds the backend | nothing has been deployed |

## 3. Repository structure

```
workspace/
  backend/
    main.ts                     boot: migrate, seed, listen (port 3100)
    app/app.module.ts           composition root (Core modules + WorkspaceModule)
    app/seed.ts                 Workspace permissions and roles; retires old roles
    app/workspace/
      api/controllers.ts        every Workspace HTTP endpoint
      clients/                  companies and people, invitations, accounts, bootstrap of the AURIC org
      projects/                 projects (team, milestones, updates), overview and context
      shared/                   roles, RBAC types, ids, helpers
      validation/schemas.ts     Zod request schemas
      db/schema.ts, executor.ts Kysely types and the typed executor
      tests/                    harness and test suites
    prisma/migrations/          6 migrations (Core baseline and security, Workspace domain, v2)
  web/src/
    App.tsx                     gate: invitation page, sign-in, internal app or client app
    internal/                   admin and team views
    client/ClientApp.tsx        client portal
    components/                 AppShell, ui kit, Sun progress visual, Select, motion
    lib/                        api client (token refresh), auth, types
  docs/                         earlier design notes (client-sun, website-theme)
  SCOPE.md, ENGINEERING-REPORT.md
```

## 4. Feature inventory

| Feature | Status | Evidence |
|---|---|---|
| Authentication (login, logout, sessions) | **Implemented and working** | Core identity; refresh rotation in `web/src/lib/api.ts`; covered by HTTP tests |
| User management | **Partially implemented** | team list, invite, change role, deactivate and reactivate (`people.service.ts`); no profile screen |
| Roles | **Implemented, needs extension** | `workspace_admin`, `team_member`, `client_user` (`shared/roles.ts`). There is no project manager; `RETIRED_ROLES` actively *converts* `project_manager` into `team_member` on every boot |
| Permissions | **Implemented and working** | `@RequirePermission` on every endpoint plus RLS. One gap: `team_member` holds `publish:update`, so team members can share updates with clients; the brief reserves that for admins and PMs |
| Invitations | **Partially implemented** | secure tokens (32 random bytes, SHA-256 stored, 7-day expiry, single use, reissue revokes the old one, role fixed by the server). Missing: invitation list with statuses, explicit revoke, project assignment on invite, project manager role, email sending (link is copied by hand) |
| Clients | **Implemented and working** | companies = Core org + registry row; client users invited per company |
| Projects | **Implemented, needs extension** | create, edit, status (no `archived`), progress, dates, team, milestones, updates. No project manager assignment (`lead_user_id` exists but is unused) |
| Tasks | **Not implemented** | v1 had `workspace_tasks`; v2 dropped it |
| Team management | **Implemented and working** | `TeamController`, `Team.tsx` |
| File management | **Not implemented** | Core files module present, unused |
| Deliverables | **Not implemented** | dropped in v2 |
| Notifications | **Not implemented** | Core notifications present, unused; no UI |
| Activity logs | **Partially implemented** | every write records a Core audit entry; there is no screen |
| Client portal | **Partially implemented** | overview, project list and detail with progress, milestones and shared updates; no files, deliverables or requests |
| Admin dashboard | **Implemented and working** | live counts, upcoming milestones, latest updates (`AdminOverview.tsx`) |

No screen shows mock data as real data. The sign-in page's test-account card is development-only: it is read
from a git-ignored `.env.local`, and the production build leaves it out.

## 5. Database

Core tables reused: `users`, `organizations`, `organization_members`, `roles`, `permissions`, `role_permissions`,
`user_roles`, `refresh_tokens`, `audit_logs`, `files`, `notifications`, `notification_templates`, outbox.

Workspace tables (v2):

| Table | Tenant (organization_id) | Key relationships and constraints |
|---|---|---|
| `workspace_companies` | AURIC org | `client_organization_id` → organizations; insert trigger forces the internal org |
| `workspace_projects` | company org | unique (org, slug); status CHECK; progress 0–100 CHECK; `mission_no` trigger; `lead_user_id` (unused) |
| `workspace_project_members` | company org | project_id → projects; user_id → users; `responsibility` text |
| `workspace_milestones` | company org | project_id → projects |
| `workspace_updates` | company org | `published_at` null = internal (restrictive RLS hides it from clients) |
| `workspace_invitations` | AURIC org | unique token_hash; role CHECK (three roles); FKs to users and target org |

RLS: `tenant_isolation` on every table, plus:
- the permissive `workspace_admin_access` and `workspace_assigned_staff` policies;
- the restrictive `client_visibility` policy on updates.

The SECURITY DEFINER helpers are `workspace_is_admin`, `workspace_is_assigned` and `workspace_is_staff`.

Integrity notes:
- The invitation role CHECK does not allow a project manager; it has to be widened.
- Project status has no `archived`.
- `workspace_project_members` has no unique (project_id, user_id). The service prevents duplicates, but the
  database does not.

## 6. Authentication and authorization

- **Passwords:** Argon2id (Core). Invited accounts are created `pending` with an unguessable password.
  Accepting sets the person's own password (12+ characters) and activates the account.
- **Sessions:** short-lived JWTs and rotating refresh tokens. Deactivation revokes every session.
- **Authorization:** checked twice:
  - RBAC on every endpoint. The UI hides controls by permission, but the server enforces it.
  - RLS in the database decides which rows each caller reaches.

  Cross-company reach for AURIC staff comes only from the RLS helpers, never from the system connection on a
  user request. The system connection is used only for Core lookups of rows the caller already reached.

## 7. Security findings

| # | Finding | Severity | Action |
|---|---|---|---|
| S1 | `team_member` can publish updates to clients (`publish:update`) | Medium | remove from team member; PM and admin only |
| S2 | No project manager role; boot converts any `project_manager` to `team_member` | Functional | add the role; stop retiring it |
| S3 | Invitations cannot be listed or revoked; no status view | Low | add list, statuses and revoke |
| S4 | No unique (project_id, user_id) on project members | Low | add a unique index (safe, additive) |
| S5 | Invitation endpoints are public with no dedicated rate limit | Low | relies on token entropy (256 bits); noted |
| S6 | `.env` holds real local credentials | Info | git-ignored; not reproduced here |

No IDOR was found. Project, milestone and update reads and writes are filtered by RLS. A client that guesses
another company's project id gets 404 (covered by the existing tests).

## 8. UI/UX

- **Shell:** one `AppShell`. Desktop has a sidebar, tablets an icon rail, phones a bottom bar. It has a
  role-specific banner and a toast.
- **Design:** the AURIC website's tokens: ink background, cream text, gold accent; Unbounded, Geist and Geist
  Mono. There is a custom `Select` and an error boundary, with page enter motion and a reduced-motion check.
- **States:** loading, empty and error states exist on the current screens. Navigation is hard-coded per role in
  `InternalApp.tsx` and `ClientApp.tsx`.
- **Gaps:** no notifications bell, profile screen, tasks, files, deliverables or requests.

## 9. Technical debt

- `controllers.ts` holds every controller in one file. New modules go in their own controller files.
- `schema.ts` is generated from the Prisma models. New tables need both the Prisma model and the generated type.
- The project-team helper reads Core tables on the system connection, which is documented and acceptable.
- Notifications are not wired, so staff are not alerted to client activity (also called out in the v1 report).

## 10. Missing features (against the brief)

- The project manager role.
- Explicit PM project assignment, including an "assign to all current projects" action.
- Tasks: assignment, statuses, priority, deadline, comments, submission, review, revision.
- Files with internal and client-shared visibility, and permission-checked downloads.
- Deliverables: versions, publishing, client feedback.
- Client requests: submit, review, convert to task.
- Invitation list, statuses, revoke, project assignment on invite, and email delivery when SMTP is configured.
- In-app notifications with read/unread status and links.
- The `archived` project status.
- Role-specific navigation and screens for PM, team member and client.

## 11. Recommended architecture

Keep everything that exists and extend it:
- **Roles:** four (`workspace_admin`, `project_manager`, `team_member`, `client_user`). Staff roles live in the
  AURIC org and the client role in the company's org, as today.
- **Project access:**
  - `workspace_project_members` gains `project_role` (`manager` | `member`).
  - `lead_user_id` stays the primary PM, kept in sync with a manager row.
  - A new SECURITY DEFINER helper, `workspace_is_manager(project, user)`, gives managers write policies on their
    own projects.
  - Assigning a task to someone also puts them on the project team, so "projects of my tasks" is the same as "my
    projects".
- **New tables:** all in the company's org, with `tenant_isolation`, admin and staff policies, and restrictive
  `client_visibility` where needed:
  - `workspace_tasks` and `workspace_task_comments`;
  - `workspace_files`, which reference Core `files`;
  - `workspace_deliverables`, `workspace_deliverable_versions` and `workspace_deliverable_feedback`;
  - `workspace_requests`.
- **Files:** bytes go through Core `FileStorageService`, with the Core file row in the AURIC org. Workspace
  authorizes against its own RLS-filtered `workspace_files` row, then streams the bytes through the API. There are
  no permanent public links.
- **Notifications:** Core `NOTIFICATION_PROVIDER`, in-app by default, plus email when SMTP is configured. The
  web reads Core's `/api/notifications`.

## 12. Roadmap

See [AURIC_WORKSPACE_IMPLEMENTATION_PLAN.md](AURIC_WORKSPACE_IMPLEMENTATION_PLAN.md).

| Required feature | Exists | Missing | Files / modules | Migration | Reuse |
|---|---|---|---|---|---|
| Four roles | 3 roles | PM | `shared/roles.ts`, `permissions.ts`, `seed.ts` | widen invitation role CHECK | Core RBAC seed |
| Invitations | issue, accept, resend | list, revoke, PM, projects, email | `clients/invitations.service.ts`, new controller | role CHECK, `project_ids` column | Core notifications for email |
| Projects + PM | projects, team | PM assignment, archived | `projects/projects.service.ts` | `project_role`, status CHECK, unique index, policies | existing RLS helpers |
| Tasks | none | everything | new `tasks/` module | new tables | audit, notifications |
| Files and deliverables | none | everything | new `files/` module | new tables | Core FileStorageService |
| Client portal | overview, projects | files, deliverables, requests, feedback | `client/ClientApp.tsx`, new `requests/` module | `workspace_requests` | existing project endpoints |
| Notifications | none | in-app list, triggers | new notifier helper, web bell | none (Core tables) | Core notifications |
