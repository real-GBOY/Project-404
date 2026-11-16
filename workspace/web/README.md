# AURIC Workspace (web)

AURIC's project system: one app with three experiences, chosen after sign-in from `GET /workspace/context`.
It shares the marketing website's design system (colours, Unbounded / Geist / Geist Mono, buttons, chips, hairline
panels, motion), so moving from the site to the workspace feels like one brand.

Everything on screen comes from the Workspace API (`../backend`, on AURIC Core). There is no sample data in the app;
an empty account says so.

## Run it

```bash
npm install
npm run dev        # http://localhost:5180 (API at http://localhost:3100/api, override with VITE_API_URL)
npm run build      # production build in dist/
npm run typecheck
```

## The three experiences

| Who | Screens |
|---|---|
| **AURIC admin** | **Overview** (companies, active projects, team, average progress, projects by status, every company orbiting AURIC, upcoming and overdue milestones, latest updates) · **Projects** (all companies, filter by status, create) · **Project** (status, progress slider, details and overview, team assignments with responsibility, milestones, updates with a "client sees this" switch) · **Companies** (create, edit, status, private notes, the company's projects, its people: invite, new link, deactivate, remove) · **Team** (invite admins or team members, change role, deactivate, new link) |
| **Team member** | **My projects**: only the projects they are assigned to. A project page is read-only except for posting updates (internal, or shared with the client). |
| **Client user** | **Overview** (the lead project's sun, active projects, progress, next milestone, project cards) · **Projects** · **Project** (status, progress, dates, overview, shared updates, the AURIC team, milestones). Read-only. Only their own company's projects and only updates marked for the client. |

**Invitations.** Admins create people; the app shows a one-time activation link to copy and send (no email provider
is configured). The person opens `#/invite/<token>`, chooses a password (12+ characters) and is signed straight in.
The link expires after 7 days; "New link" replaces it.

**Progress.** The AURIC sun is lit by progress: the core lights when the project starts, one ray per twelfth.

Permissions come from `/me`; the API enforces them (RBAC per endpoint, row-level security in the database) and the UI
only hides what would be refused.

## Responsive

- **Desktop (1024px and up):** sidebar with labels.
- **Tablet (768–1023px):** icon rail.
- **Phone (under 768px):** bottom tab bar; panels stack; forms open as full-height sheets.

## Structure

```
src/
  App.tsx                       gate: invitation page, sign-in, then admin/team or client app
  components/AppShell.tsx       sidebar / icon rail / bottom bar, page motion, toast, hash routing hook
  components/project/           shared project pieces: progress sun, cards, key facts, team, milestones, updates
  components/Select.tsx         the AURIC dropdown (drop-in for <select>)
  components/motion/            curtain, cursor, title reveal, scramble, count-up, progress ring
  internal/InternalApp.tsx      admin and team member app
  internal/views/               AdminOverview, Projects, Companies, Team, People (shared rows, invite links)
  internal/kit.tsx              loading, mutations with toasts, fields, status pill, dates
  client/ClientApp.tsx          client portal
  views/SignIn.tsx, Invite.tsx  sign-in (with the dev test-accounts card) and activation
  lib/api.ts, auth.tsx, types.ts
```

## Local test accounts

`npm run dev` shows a **Test accounts** card on the sign-in page when `web/.env.local` defines `VITE_DEV_ACCOUNTS`
(a JSON list of `{label, email, password, note}`; the file is git-ignored). One click signs in.
`import.meta.env.DEV` is false in a production build, so neither the card nor the passwords are bundled.
`npm run dev:seed` in `../backend` creates the matching companies, people (through the invitation endpoint) and
projects on a local server.

## Known gaps

- Invitation links are copied by the admin; sending them by email needs a Core notification provider.
- No in-app password change or reset yet.
