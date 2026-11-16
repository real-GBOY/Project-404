# AURIC Workspace — revised scope (v2)

Re-evaluated against the product vision of 16 Nov 2026: an internal management system with a client portal.
Simple product, AURIC Core underneath.

## 1. What changes

| Area | Before (v1) | v2 decision |
|---|---|---|
| Admin work | Staff switched into each client's space to manage it | **One central interface.** Admins and team members work from the AURIC space; the database grants admins every client's projects and team members their assigned projects (RLS policies, not app filters) |
| Roles | 5 (workspace admin, project manager, team member, client admin, client member) | **3**: `workspace_admin`, `team_member`, `client_user`. Job titles (developer, designer, project manager…) are a text field, not a role |
| Client accounts | Staff typed a first password | **Invitation link**: the admin enters name and email; the person sets their own password from the link, which activates the account |
| Team accounts | Admin-only staff creation, no deactivation | Invite, edit title and role, **deactivate / reactivate** (signs them out everywhere) |
| Companies | Registry with account manager | Company record: name, website, contact email, phone, status, private notes |
| Projects | Kind, summary, objectives, computed progress, phases, tasks, sun planner | Name, description, overview, company, **status** (planning / in progress / on hold / completed), **progress %** set by the admin, start and expected completion dates, team, optional milestones, updates |
| Progress visual | 12-ray sun planned by hand | The sun stays as the visual: its rays light with the progress percentage, the core lights when the project starts |
| Client portal | Overview, Sun View, projects, requests board, deliverables, messages | **Overview, projects, project detail** (progress, status, dates, team, milestones, updates) |

### Removed (not needed now, per section 7 of the vision)

Requests and the scope-approval gate, the request boards and drag and drop, deliverables with versions and client
decisions, internal notes (replaced by a notes field on the company), the cross-client directory table (admins now
query projects directly), the activity feed table (Core's audit log keeps the history), tasks and phases, project
conversations, the manual sun planner (contract date, core services, ray assignment), staff workspace switching.
Their tables are dropped by migration `20260116100000_workspace_v2_scope`; the only data in them was local demo data.

## 2. Data model

Core (reused, not duplicated): `users`, `organizations` (the AURIC organization plus one per client company),
`organization_members`, `roles` / `permissions` / `user_roles`, `audit_logs`, refresh tokens.

Workspace:

| Table | Lives in | Columns that matter |
|---|---|---|
| `workspace_companies` | AURIC org | client_organization_id (the company's Core org), name, website, contact_email, phone, status, notes (private) |
| `workspace_projects` | the company's org | name, description, overview, kind, status, progress_pct, start_on, due_on, mission_no, lead_user_id |
| `workspace_project_members` | the company's org | project_id, user_id (AURIC staff), responsibility |
| `workspace_milestones` | the company's org | project_id, title, due_on, completed_at |
| `workspace_updates` | the company's org | project_id, title, body, author_id, published_at (null = internal) |
| `workspace_invitations` | AURIC org | user_id, target organization, role, email, token hash, expires_at, accepted_at |

Supports many companies, many users per company, many projects per company, many team members per project.

## 3. Who can do what (enforced twice: RBAC on every endpoint, RLS in the database)

| | Admin | Team member | Client user |
|---|---|---|---|
| Companies, users, team, invitations | manage | — | — |
| Projects | all; create, edit, status, progress, team, milestones | **assigned only**, read | **own company only**, read |
| Updates | all; post client-visible or internal | assigned projects; post | own company, client-visible only |
| Private company notes, internal updates | yes | internal updates on assigned projects | never |

RLS: every workspace table keeps `tenant_isolation` (a client user sees only their company). Two permissive policies
widen it for AURIC staff working from the AURIC space: `workspace_admin_access` (role `workspace_admin` in the AURIC
organization, read and write) and `workspace_assigned_staff` (members of a project's team, read; post updates).
A restrictive policy keeps internal updates away from client sessions.

## 4. Conflicts with AURIC Core, and how they are handled

1. **Core permissions are per active organization**, but admins manage every company. Admins and team members stay in
   the AURIC organization; cross-company reach comes from the two RLS policies above (SECURITY DEFINER helpers
   `workspace_is_admin`, `workspace_is_assigned`), never from the system connection on a user request.
2. **No admin "invite" in Core identity.** Workspace owns `workspace_invitations` (token hashed, 7-day expiry). The
   account is created `pending` with an unguessable password; accepting sets the person's password through Core's
   `IdentityService.setPassword` and activates the account. Email sending needs a configured Core notification
   provider; until then the admin copies the link.
3. **No deactivate in Core identity's API.** Workspace sets the Core user to `disabled` and revokes every session
   through `IdentityService.logoutAll`. Login then refuses the account (Core's own check).
4. **Seeded roles are additive in Core.** The app seed also retires the v1 roles (moving their holders to the v2 roles)
   and removes permissions no longer used.
5. **v1 put staff inside client organizations.** Left there, Core tenant isolation (and `workspace_is_staff`) would let
   a team member read every project and internal update of that company, not just their assignments. Migration
   `20260116110000_workspace_v2_staff_out_of_client_orgs` removes AURIC staff's memberships and roles from client
   organizations; v2 never adds them (companies are created with no members, and an email that already has an
   account cannot be invited again).

## 5. Roadmap

1. Migration and types. 2. Backend modules (companies, team, projects, updates, invitations, overview).
3. Tests (database guarantees and HTTP workflows). 4. Frontend: admin dashboard, team member view, client portal,
invitation page. 5. Seed, run, verify in the browser. 6. Report.
