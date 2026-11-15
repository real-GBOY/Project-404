# AURIC Workspace

The private workspace every AURIC client signs in to: their projects, team, requests, deliverables and
conversations in one place. It is a separate app from the marketing website (`../Auric`), built on the same
design system: the same colors, Unbounded / Geist / Geist Mono type, buttons, chips, hairline panels and
motion easing, so moving from the site to the workspace feels like one brand.

> **Prototype.** Everything runs in the browser with fictional demo data (Halden Hotels and its team are
> invented). There is no server, sign-in, upload or real-time sync. Approving, sending a request or a
> message changes the screen for that tab only, and a reload starts the demo over.

## Run it

```bash
npm install
npm run dev        # http://localhost:5180
npm run build      # production build in dist/
npm run typecheck
```

## What's in it

| Section | What the client can do |
|---|---|
| **Overview** | Greeting, active projects, overall progress, items awaiting review, open requests; a "Needs you" list; switch between active projects; upcoming milestones; recent activity |
| **Projects** | Every project with status, progress, team, dates and current milestone. A project page has Overview (summary, objectives), Plan (tasks by phase, filter to your own), Timeline (phase chart with milestones and today), Team (who owns what), Deliverables, Conversation and History |
| **Requests** | Open and completed requests, each with an owner, a status track and its history. New request: project, type (revision, new task, extra service, support), details, attachments, preferred date, priority. Out-of-scope work waits for the client's go-ahead |
| **Deliverables** | Previews of videos, builds, documents and designs; version history; approve, or request changes (which becomes a tracked request); download (switched off in the demo) |
| **Messages** | One conversation per project plus Support, searchable |
| **Notifications** | Bell in the top bar, all / unread, mark as read, each links to the thing it's about |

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
  lib/data.ts             demo data (fictional)
  lib/store.tsx           in-memory state and routes
  lib/format.ts           dates
  views/                  Overview, Projects, Requests, Deliverables, Messages, shared parts
```

Status colors are kept to the brand: gold = moving, cream = needs you, green = done, grey = queued.

## Going live

To make it real it needs: sign-in per client company (invite-only), an API for projects / tasks /
requests / deliverables / messages, file storage for uploads and versions, and notifications by email.
