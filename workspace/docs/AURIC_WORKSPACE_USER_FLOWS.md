# AURIC Workspace — how to do everything

Local app: http://localhost:5180 (API on :3100). Test accounts are one click on the sign-in page.

| Role | Test account | Sees |
|---|---|---|
| Admin | admin@auric.local | Everything |
| Project manager | pm@auric.local (Priya) | Only projects they manage |
| Team member | dev@auric.local (Tariq) | Only projects they are on, and their tasks |
| Client | client@demo-client.test (Dana, Demo Client) | Only their own company's projects, and only what is shared with them |

---

## 0. First-time setup (Admin) — do these in order

1. **Add a client company** — Clients → New company. Name, website, contact email, phone, notes.
2. **Invite the client's people** — open the company → Add user (name, email). An invitation link is created.
   Email is not set up yet, so **copy the link and send it yourself** (WhatsApp, email). They open it, set a
   password, and are in.
3. **Invite your team** — Work Team → Invite. Choose the role: Admin, Project manager or Team member. Same link flow.
4. **Create a project** — Projects → New project. Pick the company, kind (video, design, website, app…), status,
   start and due dates, description and overview, and the **project manager**.
5. **Build the team** — open the project → Team → Add (pick a person, write their responsibility, e.g.
   "Front-end engineer"). Or from Work Team → a person → Add to projects.
6. **Plan it** — on the project: add **milestones** (title + due date). Progress % is set on the project.

Pending invitations: Invitations page → see status, **Resend** (new link) or **Revoke**. Links expire.

---

## 1. Project work (Project manager, or Admin)

**Tasks** — Tasks → New task (or from the project). Title, description, assignee (must be on the project team),
priority (low / normal / high / urgent), due date.

Task life cycle:

```
todo → in_progress → in_review → completed
                         ↓
                  revision_needed → in_progress → in_review …
```

- The team member moves it to **in progress**, then **Submit for review** (with a note or file).
- The PM **Reviews**: **Approve** (→ completed) or **Ask for changes** (→ revision needed, with a note).
- Everyone on the task can **comment**. The task shows its full activity history.

**Files** — Files → Upload (up to 25 MB), attach to a project and optionally a task.
Each file is **Internal** (team only) or **Client** (shared with the client). Change visibility any time.

**Editing files** — press **Edit** on a file to change its name, description, who sees it, and which milestone or
task of its project it belongs to. The project's manager and admins can edit any file on their projects; whoever
uploaded a file can edit it while it is internal; clients cannot edit. What a file *is* never changes: its content,
project, uploader and request (to change content, upload a new file). A file in a deliverable version cannot be made
internal, and a file's task or milestone must be on the same project. The database enforces these rules too.

**Deliverables** (what the client approves):
1. New deliverable on the project (title, description).
2. **Add a version** — upload a file, pick an existing project file, or paste a link (v1, v2, v3…).
3. **Publish** — only now does the client see it.
4. Client gives feedback; you add the next version if changes are requested.

**Updates** (news for the client) — on the project: write an update. Team members post internal updates; the
PM/Admin can post straight to the client, or press **Share with client** on any internal update later.

**Client requests** — Requests list: **Review** (accept / decline with a note) or **Convert to task** (creates a
task on the project and links it; only people on the project can be assigned). Everyone on the project's team is
notified of a new request and can read it (and its attachments) under **Requests**; the PM/Admin reviews it.

**Milestone files** — on the project, each milestone has **Add a file**. You are asked whether to share it with the
client (they see it on that milestone) or keep it AURIC-only.

---

## 2. Team member flow (Tariq)

Dashboard → My tasks → open a task → **Start** → do the work → upload files / comment → **Submit for review**.
If the PM asks for changes it comes back as **Revision needed** with the note. Notifications (bell) tell them
when they are assigned, when a review comes back, and so on.

---

## 3. Client flow (Dana)

- **Overview** — their projects, progress, next milestones.
- **My Projects** — status, milestones, published updates, team names.
- **Deliverables** — open a published version → **Approve**, **Request changes**, or **Comment**.
- **Files** — only files marked *Client*. Download.
- **Requests** — ask for a **new service**, something on a project, or a **revision**, with **files attached**
  (briefs, references). They can add more files while the request is open, and see its status.
- **Updates** — everything AURIC has published to them.
- **Profile** — their details, sign out everywhere.

Clients never see internal files, draft updates, tasks, other companies, or other clients.

---

## 4. Everyone

- **Notifications** — bell icon; refreshes every minute.
- **Profile / Account** — name, sign out of all devices.
- **Settings** (Admin) — workspace settings and whether email is configured.

---

## 5. Try the whole thing in 10 minutes

1. Admin: create project "Test website" for Demo Client, manager **Priya**, add **Tariq** to the team, add two milestones.
2. Priya: create a task for Tariq. Add a deliverable, upload v1, **publish** it.
3. Tariq: start the task, submit it for review.
4. Priya: ask for changes → Tariq resubmits → Priya approves.
5. Dana: open the deliverable → Request changes. Send a request for "a new landing page".
6. Priya: upload v2 of the deliverable; convert Dana's request to a task.
7. Dana: approve v2.

---

## 6. What is still missing

### Must do before real clients use it
| # | Missing | Why it matters |
|---|---|---|
| 1 | **Email (SMTP)** not configured | Invitations and notifications are not emailed; links are copied by hand. Needs `AURIC_SMTP_URL` + `AURIC_MAIL_FROM` (e.g. the Zoho mailbox). |
| 2 | **Change password / forgot password** | No screen for it; password reset depends on email (#1). |
| 3 | **Deployment** | Not hosted anywhere: needs production database, secrets, HTTPS, CORS, domain, backups. Needs your approval. |
| 4 | ~~File storage~~ | Done: files are on Cloudflare R2 (bucket `mizan-files`, prefix `workspace-dev`; tests use `workspace-e2e`). Production should use its own prefix (e.g. `workspace`). |
| 5 | ~~Removing a client leaves their account active~~ | Fixed: removing someone from their only company deactivates the account and ends their sessions. |
| 6 | **v3 code not committed** | All of v3 is uncommitted on `feat/workspace-v3`. |

### Should do soon
| # | Missing | Note |
|---|---|---|
| 7 | One manager per project not enforced in the database | The app enforces it; a database rule would stop bad data. |
| 8 | ~~Tests write files into the dev `storage/` folder~~ | Fixed: browser tests use their own database and R2 prefix (`npm run e2e` in `workspace/web`). |
| 9 | Activity-log screen for admins | Every change is recorded, but there is no page to browse it. |
| 10 | Real-time notifications | Currently refresh every 60 s. |
| 11 | Uploads over 25 MB (video) | Needs direct-to-storage uploads (Core supports presigned uploads; not wired). |
| 12 | Web bundle size (>500 kB) | Code-splitting would make first load faster. |
| 13 | Several managers per project in the UI | Data allows it; the UI shows one primary PM. |

### Nice to have
Arabic interface, invoices/billing, time tracking, calendar view of milestones, client approvals by email link.

---

## 7. Automated end-to-end test

`npm run e2e` in `workspace/web` runs all of the above in a real browser (Playwright), on a throw-away database and
Cloudflare R2 (`workspace-e2e/`): 23 steps covering setup and invitations, the task review cycle, files and
deliverables, updates, requests with attachments, milestone files, and the access boundaries between roles and
companies, file editing and its consistency rules, and session renewal across tabs (tokens expire every 20 s in
the test). `E2E_STORAGE=local npm run e2e` keeps files on disk instead.
