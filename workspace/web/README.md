# AURIC Workspace

The private workspace every AURIC client signs in to: their projects, team, requests, deliverables and
conversations in one place. It is a separate app from the marketing website (`../Auric`), built on the same
design system: the same colors, Unbounded / Geist / Geist Mono type, buttons, chips, hairline panels and
motion easing, so moving from the site to the workspace feels like one brand.

> **Live client portal.** It signs in against the Workspace API (`../backend`, AURIC Core identity and
> organizations) and shows only what the signed-in client's organization may see. Nothing on screen is
> sample data: with no projects yet it says so. Approving, requesting changes, submitting or cancelling a
> request and messaging all call the API, and the screen reloads from the server afterwards.

## Run it

```bash
npm install
npm run dev        # http://localhost:5180 (API at http://localhost:3100/api, override with VITE_API_URL)
npm run build      # production build in dist/
npm run typecheck
```

## What's in it

| Section | What the client can do |
|---|---|
| **Overview** | Greeting, active projects, overall progress, items awaiting review, open requests; a "Needs you" list; switch between active projects; upcoming milestones; recent activity |
| **Projects** | Every project with status, progress, team, dates and current milestone. A project page has Overview (summary, objectives), Plan (tasks by phase, filter to your own), Timeline (phase chart with milestones and today), Team (who owns what), Deliverables, Conversation and History |
| **Requests** | Open and completed requests, each with an owner, a status track and its history. New request: project, type (revision, new task, extra service, support), details, preferred date, priority. A client can cancel their own request while it is unstarted. Out-of-scope work waits for AURIC's recorded approval (the client sees that it is being checked) |
| **Deliverables** | Version history with who/when/why; open each version's file or link; approve, or request changes with a reason (which becomes a tracked request). Only client administrators can decide |
| **Messages** | One conversation per project (Core messaging), shared by the project's AURIC team and the client's contacts; refreshes every few seconds |
| **Notifications** | Bell in the top bar: recent project activity by other people, marked read on this device |

## The internal AURIC portal

The same app serves AURIC staff. After sign-in `GET /workspace/context` says whether the person is staff and
which organization they are in, and the app shows the matching experience (`src/internal/`). Permissions come
from `/me`; the API enforces them and the UI only hides what would be refused.

| Where | Screens |
|---|---|
| **In AURIC's own organization** | **Directory** (every client's projects, progress, open requests, awaiting review), **Clients** (registry, onboard a client, people with access and their roles, status, private notes) |
| **Inside a client's organization** (via Open workspace, a directory row, or the workspace switcher) | **Projects** (create, status, phases, milestones, tasks with an internal-only flag, project team, activity feed including internal entries, the shared conversation), **Requests** (triage scope, record approval or refusal, move through statuses, assign an owner, history), **Deliverables** (drafts, versions, publish, client decisions), **Updates** (draft, edit, publish) |

Switching organization uses Core's token refresh, so a staff member only ever sees clients they were given
access to. Private notes live only in AURIC's organization and are not reachable from a client workspace.

## Responsive

- **Desktop (1024px and up):** full sidebar with labels; two-column overview from 1280px.
- **Tablet (768–1023px):** icon rail instead of the sidebar; panels stack.
- **Phone (under 768px):** bottom tab bar; tables become stacked rows; the timeline becomes a vertical
  milestone list; side panels open as full-height sheets; messages open full-screen with a back link.

## Structure

```
src/
  App.tsx                 hash routing (no router dependency, like the website)
  components/Shell.tsx    sidebar / icon rail / bottom tabs, top bar, notifications, toast
  components/ui.tsx       logo, icons, avatars, progress, status tags, sheets
  lib/api.ts              HTTP client, session in localStorage, token refresh
  lib/auth.tsx            sign-in / sign-out context
  lib/load.ts             API responses -> the view models the screens read
  lib/data.ts             view-model types and the registries load.ts fills
  lib/store.tsx           server-backed state, actions, messaging sync, routes
  lib/format.ts           dates
  views/                  Overview, Projects, Requests, Deliverables, Messages, shared parts
```

Status colors are kept to the brand: gold = moving, cream = needs you, green = done, grey = queued.

## Local test accounts

`npm run dev` shows a **Test accounts** card on the sign-in page when `web/.env.local` defines
`VITE_DEV_ACCOUNTS` (a JSON list of `{label, email, password, note, org?}`; the file is git-ignored). One click
signs in. `import.meta.env.DEV` is false in a production build, so neither the card nor the passwords are
bundled.

## Known gaps

- File upload for requests and deliverables (versions are links for now; Core's file storage is not wired in).
- Messages refresh by polling, not by Core's realtime socket.
- Notifications are derived from project activity, not Core's notification service or email.
- Sign-in requires an account created by AURIC staff; there is no invite email or in-app password change yet.
