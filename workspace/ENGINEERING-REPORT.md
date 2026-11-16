# AURIC Workspace: engineering report

## v2 (branch `feat/workspace-v2`): simplified scope

The product was re-scoped to an internal management system plus a client portal. See [SCOPE.md](SCOPE.md) for
what changed, the data model, the permission matrix and the Core conflicts. Sections A–G below describe v1 and
are kept for history; where they mention requests, deliverables, tasks, phases, conversations or private notes
as tables, those were removed in v2.

- **Data:** companies (Core organizations plus a registry row), projects (status, progress %, dates, description,
  overview), team assignments with a responsibility, milestones, updates (internal or shared with the client),
  invitations. Migrations `20260116100000_workspace_v2_scope` and `20260116110000_workspace_v2_staff_out_of_client_orgs`.
- **Roles:** `workspace_admin`, `team_member` (sees only assigned projects; may post updates there),
  `client_user` (own company only, read-only, shared updates only).
- **Tests:** 24 pass (`npm test` in `backend`): 5 role checks, 8 database isolation checks, 11 HTTP workflow tests.
  Backend typecheck and lint clean; web typecheck, lint (warnings only) and build clean.
- **Verified in the browser on the local servers:** admin overview with live counts; set progress; post a
  client-visible update; create a project, assign a team member, add a milestone; invite a client user, activate
  from the link and land in their portal; the client sees the shared update but not the internal one and only their
  company's projects (admin and write endpoints answer 403 for their token); a team member sees only their assigned
  project, read-only, with 403 on every admin action; deactivate a team member (login refused with
  `identity.account_not_active`) and reactivate.

## v1

Branch `feat/workspace` in `E:\Clients\Project 404`. Everything is under `workspace/`; the AURIC Core, Mizan
and Atlas sources, and the repository's root files, are unchanged (`git diff e00053a feat/workspace` touches
only `workspace/`: 97 files, about 13.8k lines added). Nothing has been pushed or deployed.

## A. Transformation summary

The prototype (a front-end-only client portal with fictional demo data) is now **AURIC Workspace**: one
product with two experiences on a real backend.

- **Client portal**: clients sign in and see their projects, plan and timeline, team, deliverables (versions,
  approve or request changes), requests (submit, follow, cancel), a conversation per project, and activity.
- **Internal AURIC portal**: staff manage clients and who has access, projects, team, tasks and milestones
  (including internal-only tasks), requests (scope triage, recorded approval or refusal, status, owner),
  deliverables (draft, versions, publish), updates (draft, publish), private notes, and a cross-client
  directory.
- **Built on AURIC Core** as a separate deployment, the same pattern as Atlas and Mizan: own database, own
  Prisma project and migrations, own roles, Core imported as source.

Phases (one commit each): 1 foundation `335ac06`, 2 domain schema and RLS `d998400`, 3 domain API `30a0186`,
4 client portal wired to the API `8d7b54a`, 5 internal portal `d6b8749`, 6 this verification and report.

## B. Core integration

Workspace uses Core's own mechanisms; there is no parallel identity, permission or tenancy system.

| Need | Core capability used |
|---|---|
| Accounts, sessions | `identity`: Argon2id passwords, JWT access tokens, rotating refresh tokens, login with an active organization |
| Client = tenant | `organizations`: one organization per client; AURIC has its own, marked `settings.workspaceKind = 'internal'` |
| Who can do what | `rbac`: 29 `action:resource` permissions and 5 global roles seeded by the app; assignments are tenant-scoped |
| Data isolation | PostgreSQL RLS on every table via `app.organization_id`; three DB roles (owner, `NOBYPASSRLS` app, `BYPASSRLS` system) |
| Audit | `audit` logger inside each use case's transaction |
| Messaging | `messaging`: one Core conversation per project; Workspace only decides who is in it |
| Queries, transactions | Kysely through Core's ambient executor and `UnitOfWork` |

Deviations, all inside `workspace/`:
- Core gates sign-in on a verified email and no mail provider is configured. Accounts AURIC provisions (the
  first administrator, client contacts staff add) are recorded as verified at creation, attributed and audited,
  through a direct update of the `users` row (`clients/accounts.service.ts`). Self sign-up is untouched.
- `app/pg-types.ts` makes the `pg` driver return `DATE` columns as `YYYY-MM-DD` strings for this process.
  Without it, dates shifted by a day east of UTC.
- Workspace runs its own migration runner (as Atlas does) and its own Postgres login roles
  (`auric_workspace_app`, `auric_workspace_system`) so shared roles and other products are never touched.

## C. Architecture

**Tenancy.** Client data lives in the client's organization. Internal data (client registry, private notes,
project directory) lives in AURIC's organization. A staff member works in one organization at a time; moving
between AURIC and a client uses Core's token refresh with an organization id, so access follows membership.

**Separation of identities.** AURIC staff are members of the AURIC organization and are added to each client
organization explicitly, with an internal role. Client contacts hold client roles in their own organization
only. The API refuses to give staff a client role or a client contact an internal role. Client roles hold none
of the 20 internal-only permissions (checked by a test).

**Database-enforced rules** (migration `20260115120000_workspace_core_domain`, 16 tables):
- RLS `tenant_isolation` on all tables (enabled and forced), plus RESTRICTIVE `client_visibility` policies:
  unpublished updates and deliverables, their versions and decisions, internal-only tasks and internal activity
  are invisible to client sessions and visible to staff.
- A trigger keeps internal tables in the internal organization only.
- CHECK constraints: out-of-scope work cannot be in progress or done until approved; every approval or refusal
  names who and when; "no scope impact" and "approval not required" are the same fact; a published deliverable
  or update has a publisher; asking for changes needs a reason.

**Application layer.** Thin controllers with Zod validation, `@RequirePermission`, services that each own a
transaction and write an audit entry. Domain code decides on permissions, never on role names.

**Workflow rules as implemented.** Requests have explicit statuses and an owner. A request may change scope:
staff triage it, and approval is recorded before it can start. Deliverable decisions are recorded per version;
changes requested open a tracked revision request. Updates and deliverables are drafts until published by an
attributed member. Internal notes and internal tasks never appear in client-facing responses (tested).

**Finance.** Not built, as agreed. Room is left: finance tables would live in AURIC's organization keyed by
client organization and project, with its own `finance` permissions, without touching existing ones.

## D. The Workspace

Backend: 45 endpoints under `/api/workspace/*` plus Core's own (`/auth`, `/me`, `/conversations`). Web: React +
Vite + Tailwind in the existing design system; the client portal's screens are the preserved prototype wired
to the API, and the internal portal reuses the same primitives.

| Module | Client side | Internal side |
|---|---|---|
| Client management | none | registry, onboarding, status, access and roles, private notes |
| Projects, team | read | create, edit, status, team assignment |
| Tasks, milestones | read client-visible | create, assign, complete, internal-only flag |
| Requests, approvals | submit, follow, cancel own | triage scope, approve or refuse, status, owner |
| Deliverables, versions | review, approve or request changes (client admins only) | draft, versions, publish |
| Communication | project conversation, published updates | same conversation, draft and publish updates |
| Activity, audit | client-visible activity | full activity; audit entries in the database |
| Internal operations | none | directory across clients, private notes |
| Financial overview | none | not built; architecture allows it |

## E. Quality assurance

Run on this machine against real PostgreSQL 18, not mocked:

| Check | Result |
|---|---|
| Backend typecheck, lint | pass |
| Web typecheck, build | pass; lint 0 errors, 15 `react-refresh` style warnings |
| Roles tests (7) | pass: client roles hold no internal permission; only client admins approve; only PM and admin publish or decide scope |
| Database tests (18), as the `NOBYPASSRLS` role | pass: cross-tenant read, write, update and delete blocked; internal tables hidden; drafts hidden; every CHECK and the internal-org trigger fire |
| End-to-end over HTTP (16), real login and JWTs, email gate on | pass: onboarding two clients, audience separation, a full project, the approval gate, in-scope and declined requests, deliverable review through two rounds, publish-only updates, the shared conversation (including three simultaneous opens creating one thread), isolation between clients, notes and directory refused to clients, audit entries |
| Browser, client portal | sign-in, bad password, request changes, submit a request (scope-check message and cancel shown), approve a deliverable, messages, project timeline, mobile layout |
| Browser, internal portal | workspace choice, directory, open a project from a directory row, triage and move a request, create a deliverable draft and publish it, draft and publish an update, client page with people and notes |
| Live isolation | a second client's user saw 0 projects and 0 requests, got 404 on another client's project, 403 on the registry, notes and directory, and could not sign in to another client's organization |

Defects found by running it, now fixed: duplicate conversations from simultaneous opens (advisory lock);
doubled project list from overlapping loads; dates one day early; staff and client seeing different progress
figures; a test run that booted against the development database (tests now force the throwaway database).

Not covered by tests or by a browser run: the add-member, create-client and notes forms (their endpoints are
covered by the HTTP tests), keyboard and screen-reader behaviour, and anything under load. There is no CI.

### Addendum: full pass in Chrome with six accounts

Six local test accounts (admin, project manager, team member, client administrator, client member, and a
second client's administrator) are listed on the sign-in page as a **development-only card**. The list comes
from the git-ignored `web/.env.local`, and a production build contains neither the card nor the passwords
(checked by searching the built bundle). Driving every flow in Chrome with these accounts found and fixed:

- a blank page when a staff thread rendered (an effect returned a value), plus no error boundary, so any crash
  was a blank screen: a boundary now shows a message and a way back;
- a **crash** for a client with no projects opening "New request";
- staff could not create staff accounts at all (no endpoint): added `POST /workspace/staff` and a Team screen;
- non-administrator staff could browse **every** client in the registry, directory and notes. They now see only
  the clients they were given access to (tested over HTTP);
- message senders showed as "Team member" or "AURIC team": names now come from the conversation's members;
- a deliverable awaiting a client **administrator** was shown as "needs your review" to a client member, and
  empty states for no projects or conversations were missing or contradictory;
- the last user's page stayed selected after signing in as someone else.

Backend tests are now 41 (adds staff creation and scoped client visibility).

## F. Execution

- Followed the constraints: original Core, Mizan and Atlas untouched; controlled phases, each committed
  after verification; nothing pushed or deployed; the application was run and real workflows exercised.
- Shared PostgreSQL roles and other products' databases were never modified. One scratch development
  database (`auric_workspace`) was dropped and recreated twice while it held only my own test data.
- Run it: `workspace/backend/.env` (git-ignored) holds the database URLs and a bootstrap administrator
  (`AURIC_BOOTSTRAP_ADMIN_EMAIL`, `_PASSWORD`). Start the API with `npm run dev` in `workspace/backend` (port
  3100, applies migrations, seeds roles, creates the internal organization if it is missing) and the web with
  `npm run dev` in `workspace/web` (port 5180). `npm run provision-roles` creates the Workspace DB roles.
  Tests: `npx vitest run` in `workspace/backend` (needs the roles and a reachable Postgres).
- The development database holds a "Demo Client" and a "Second Co" created through the API for verification.

## G. Outstanding issues and recommendations

Before this could go live:
1. **No invite or password flow.** Staff set a client contact's first password and must pass it on out of
   band; there is no forced change at first login and no change-password screen (Core's endpoint exists).
   Add email invites through Core notifications and a first-login password change.
2. **Email provider** is not configured, so verification, reset and notification emails are not sent.
3. **Deployment** is undone: production database and roles, secrets, a strong `AURIC_JWT_SECRET`, CORS
   origins, HTTPS, the hosting target and a backup plan. Deploying needs your approval.
4. **File storage**: deliverable versions and request attachments are links; Core's file service (presigned
   upload) is not wired in.
5. **Realtime and notifications**: messages poll every 8 seconds, and portal notifications are derived from
   project activity rather than Core's notification service or the socket.
6. **No audit-log screen**; entries exist (`audit_logs`) and project activity is visible.
7. **Directory refresh** runs after each change in-process; if it fails, the next change repairs it. An outbox
   worker would make it durable.
8. **Operational**: add CI (typecheck, lint, tests against Postgres), rate limits on the Workspace routes,
   an accessibility pass, and a load test.
9. **Direct `users` update** for provisioned accounts and the global `DATE` parser are pragmatic; if Core adds
   an admin-provision call or typed dates, switch to them.
10. **Staff get no alerts** when a client messages, requests or decides; they find out by opening the screens.
11. **Finance** is the next module when wanted.

Housekeeping: the website repo (`E:\Clients\AURIC\Auric`) still has the earlier recommendation to rotate the
Vercel token, Turnstile secret and EmailJS private key that were pasted in chat; an empty locked
`E:\Clients\AURIC\auric-workspace\backend` folder can be deleted once the editor releases it; Git reports CRLF
to LF conversions on some files, which is harmless.
