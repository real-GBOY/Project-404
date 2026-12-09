import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { asApp, hasWorkspaceTestDb, prepareDatabase, withOwner } from "./db-harness.js";

/**
 * AURIC Workspace v3 end to end over real HTTP, against the real database as the restricted application role:
 * the four roles, invitations (project managers, revoke, expiry, duplicates, no role escalation), project manager
 * assignment, tasks (assign, start, submit, revise, approve), files (internal, client-shared, deliverable),
 * deliverables (draft, publish, feedback), client requests, notifications, and who can reach what.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const PASSWORD = "a-long-test-passphrase-3";
const stamp = Date.now();
const email = (n: string) => `${n}.${stamp}@v3.test`;

describe.skipIf(!hasWorkspaceTestDb)("AURIC Workspace v3 over HTTP", () => {
  let app: NestFastifyApplication;
  let auricOrg = "";
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};

  async function call(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token?: string, body?: unknown) {
    const res = await app.inject({
      method,
      url: `/api${url}`,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { payload: JSON.stringify(body) } : {}),
    });
    let json: Json = {};
    try {
      json = res.body ? JSON.parse(res.body) : {};
    } catch {
      json = { raw: res.body };
    }
    return { status: res.statusCode, json, body: res.body, headers: res.headers };
  }
  async function upload(projectId: string, token: string, name: string, content: string, fields: Record<string, string> = {}) {
    const boundary = `----auric${Math.random().toString(16).slice(2)}`;
    const parts = Object.entries(fields).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--${boundary}--\r\n`);
    const res = await app.inject({
      method: "POST",
      url: `/api/workspace/projects/${projectId}/files`,
      headers: { authorization: `Bearer ${token}`, "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: parts.join(""),
    });
    return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json };
  }
  async function login(name: string, who: string, organizationId?: string) {
    const r = await call("POST", "/auth/login", undefined, { email: email(who), password: PASSWORD, ...(organizationId ? { organizationId } : {}) });
    expect(r.status, `login ${who}: ${JSON.stringify(r.json)}`).toBe(201);
    tok[name] = r.json.tokens.accessToken;
    return r.json;
  }
  async function accept(token: string, extra: Json = {}) {
    const r = await call("POST", `/workspace/invitations/${token}/accept`, undefined, { password: PASSWORD, ...extra });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    return r.json;
  }
  async function staff(key: string, role: string, extra: Json = {}) {
    const r = await call("POST", "/workspace/team", tok.admin, { name: key[0]!.toUpperCase() + key.slice(1), email: email(key), role, ...extra });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    id[key] = r.json.userId;
    return r.json;
  }
  async function notifications(token: string) {
    return (await call("GET", "/notifications", token)).json.notifications as Json[];
  }

  beforeAll(async () => {
    process.env.AURIC_BOOTSTRAP_ADMIN_EMAIL = email("admin");
    process.env.AURIC_BOOTSTRAP_ADMIN_PASSWORD = PASSWORD;
    await prepareDatabase();
    const { getConfig } = await import("@core/kernel/config.js");
    const { configureAuricHttp } = await import("@core/http/bootstrap.js");
    const { AppModule } = await import("@workspace/app.module.js");
    const { AppSeedService } = await import("@workspace/seed.js");
    const { WORKER_AUTOSTART } = await import("@core/kernel/tokens.js");
    const { Test } = await import("@nestjs/testing");
    const { FastifyAdapter } = await import("@nestjs/platform-fastify");
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WORKER_AUTOSTART).useValue(false).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ bodyLimit: 1_048_576 }));
    await configureAuricHttp(app, getConfig());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await app.get(AppSeedService).seed();
    auricOrg = (await withOwner((c) => c.query(`select id from organizations where settings->>'workspaceKind' = 'internal'`))).rows[0].id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  // ── Setup: companies, client users, projects ───────────────────────────────

  it("sets up two companies, their client users and three projects", async () => {
    id.admin = (await login("admin", "admin", auricOrg)).user.id;
    for (const [key, name] of [["acme", "Acme"], ["globex", "Globex"]] as const) {
      const c = await call("POST", "/workspace/companies", tok.admin, { name });
      expect(c.status, JSON.stringify(c.json)).toBe(201);
      id[key] = c.json.id;
      id[`${key}Org`] = c.json.clientOrganizationId;
    }
    for (const [who, company] of [["ana", "acme"], ["gus", "globex"]] as const) {
      const inv = await call("POST", `/workspace/companies/${id[company]}/users`, tok.admin, { name: who, email: email(who) });
      expect(inv.status, JSON.stringify(inv.json)).toBe(201);
      expect(inv.json.invite.emailSent).toBe(false); // no SMTP configured here: the API says so instead of pretending
      expect(inv.json.invite.link).toContain(`#/invite/${inv.json.invite.token}`);
      id[who] = inv.json.userId;
      await accept(inv.json.invite.token);
      await login(who, who);
    }
    for (const [key, company, name] of [["site", "acme", "Acme site"], ["film", "acme", "Acme film"], ["app", "globex", "Globex app"]] as const) {
      const p = await call("POST", "/workspace/projects", tok.admin, { companyId: id[company], name, status: "in_progress" });
      expect(p.status, JSON.stringify(p.json)).toBe(201);
      id[key] = p.json.id;
    }
  });

  // ── Invitations ────────────────────────────────────────────────────────────

  it("invites a project manager with projects; accepting makes them manager of exactly those", async () => {
    const inv = await staff("pam", "project_manager", { projectIds: [id.site] });
    // A team member's invitation cannot carry projects.
    expect((await call("POST", "/workspace/team", tok.admin, { name: "X", email: email("x"), role: "team_member", projectIds: [id.site] })).status).toBe(400);
    const list = await call("GET", "/workspace/team/invitations", tok.admin);
    expect(list.json.find((i: Json) => i.userId === id.pam)).toMatchObject({ status: "pending", role: "project_manager", projectIds: [id.site], emailSent: false });
    // The invitee cannot choose their role: extra fields are ignored, the invitation decides.
    expect((await call("GET", `/workspace/invitations/${inv.invite.token}`)).json.role).toBe("project_manager");
    await accept(inv.invite.token, { role: "workspace_admin" });
    await login("pam", "pam");
    expect((await call("GET", "/workspace/context", tok.pam)).json).toMatchObject({ role: "manager", kind: "internal" });
    expect((await call("GET", "/workspace/projects", tok.pam)).json.map((p: Json) => p.id)).toEqual([id.site]);
    expect((await call("GET", "/workspace/team/invitations", tok.admin)).json.find((i: Json) => i.userId === id.pam).status).toBe("accepted");
    expect((await call("GET", `/workspace/projects/${id.site}`, tok.admin)).json.manager).toMatchObject({ userId: id.pam });
  });

  it("revokes, expires and resends invitations; links stop working; an email is never invited twice", async () => {
    const rex = await staff("rex", "team_member");
    const listed = (await call("GET", "/workspace/team/invitations", tok.admin)).json.find((i: Json) => i.userId === id.rex);
    expect((await call("POST", `/workspace/team/invitations/${listed.id}/revoke`, tok.admin)).status).toBe(200);
    expect((await call("GET", `/workspace/invitations/${rex.invite.token}`)).status).toBe(404);
    expect((await call("POST", `/workspace/invitations/${rex.invite.token}/accept`, undefined, { password: PASSWORD })).status).toBe(404);
    expect((await call("POST", `/workspace/team/invitations/${listed.id}/revoke`, tok.admin)).status).toBe(409);
    // Resend: a fresh link that works.
    const again = await call("POST", `/workspace/team/invitations/${listed.id}/resend`, tok.admin);
    expect(again.status, JSON.stringify(again.json)).toBe(201);
    await accept(again.json.token);
    await login("rex", "rex");

    // Expiry.
    const old = await staff("olga", "team_member", { expiresInDays: 1 });
    await withOwner((c) => c.query(`update workspace_invitations set expires_at = now() - interval '1 minute' where user_id = $1`, [id.olga]));
    expect((await call("POST", `/workspace/invitations/${old.invite.token}/accept`, undefined, { password: PASSWORD })).status).toBe(409);
    expect((await call("GET", "/workspace/team/invitations", tok.admin)).json.find((i: Json) => i.userId === id.olga).status).toBe("expired");

    // Duplicates and non-admins.
    expect((await call("POST", "/workspace/team", tok.admin, { name: "Again", email: email("pam"), role: "team_member" })).status).toBe(409);
    expect((await call("GET", "/workspace/team/invitations", tok.pam)).status).toBe(403);
    expect((await call("POST", "/workspace/team", tok.pam, { name: "Y", email: email("y"), role: "workspace_admin" })).status).toBe(403);
  });

  it("invites team members; a PM sees the team without private details; team members cannot list it", async () => {
    for (const k of ["tina", "uma"]) {
      const inv = await staff(k, "team_member");
      await accept(inv.invite.token);
      await login(k, k);
    }
    expect((await call("GET", "/workspace/context", tok.tina)).json.role).toBe("team");
    const slim = await call("GET", "/workspace/team", tok.pam);
    expect(slim.status).toBe(200);
    expect(JSON.stringify(slim.json)).not.toContain("@v3.test");
    expect((await call("GET", "/workspace/team", tok.tina)).status).toBe(403);
  });

  // ── Project manager assignment ─────────────────────────────────────────────

  it("assigns a PM to every current project, but not to projects created later", async () => {
    const inv = await staff("pete", "project_manager");
    await accept(inv.invite.token);
    await login("pete", "pete");
    expect((await call("GET", "/workspace/projects", tok.pete)).json).toEqual([]);
    expect((await call("POST", `/workspace/team/${id.pete}/projects`, tok.admin, { all: true })).status).toBe(201);
    expect((await call("GET", "/workspace/projects", tok.pete)).json.map((p: Json) => p.id).sort()).toEqual([id.app, id.film, id.site].sort());
    const later = await call("POST", "/workspace/projects", tok.admin, { companyId: id.globex, name: "Globex later" });
    id.later = later.json.id;
    expect((await call("GET", `/workspace/projects/${id.later}`, tok.pete)).status).toBe(404);
    // Only project managers can be given projects; only admins give them.
    expect((await call("POST", `/workspace/team/${id.tina}/projects`, tok.admin, { all: true })).status).toBe(400);
    expect((await call("POST", `/workspace/team/${id.pete}/projects`, tok.pam, { all: true })).status).toBe(403);
  });

  it("sets and changes a project's manager; PMs reach only projects they manage", async () => {
    expect((await call("GET", `/workspace/projects/${id.film}`, tok.pam)).status).toBe(404);
    expect((await call("PATCH", `/workspace/projects/${id.film}`, tok.pam, { progressPct: 50 })).status).toBe(404);
    expect((await call("PUT", `/workspace/projects/${id.film}/manager`, tok.admin, { managerId: id.pam })).status).toBe(200);
    expect((await call("GET", `/workspace/projects/${id.film}`, tok.pam)).json.manager.userId).toBe(id.pam);
    expect((await call("PATCH", `/workspace/projects/${id.film}`, tok.pam, { progressPct: 50 })).json.progressPct).toBe(50);
    // A team member cannot be a project manager; a PM cannot choose managers.
    expect((await call("PUT", `/workspace/projects/${id.film}/manager`, tok.admin, { managerId: id.tina })).status).toBe(400);
    expect((await call("PUT", `/workspace/projects/${id.film}/manager`, tok.pam, { managerId: id.pete })).status).toBe(403);
    // Change the manager: the previous one stays on the team as a member, so loses manager rights.
    expect((await call("PUT", `/workspace/projects/${id.film}/manager`, tok.admin, { managerId: id.pete })).status).toBe(200);
    expect((await call("PATCH", `/workspace/projects/${id.film}`, tok.pam, { progressPct: 60 })).status).toBeGreaterThanOrEqual(400);
    expect((await call("PUT", `/workspace/projects/${id.film}/manager`, tok.admin, { managerId: id.pam })).status).toBe(200);
    // The archived status exists.
    expect((await call("PATCH", `/workspace/projects/${id.later}`, tok.admin, { status: "archived" })).json.status).toBe("archived");
    // A PM was notified of the assignment.
    expect((await notifications(tok.pam)).some((n) => n.type === "workspace.project.assigned")).toBe(true);
  });

  // ── Tasks ──────────────────────────────────────────────────────────────────

  it("lets the project's manager create and assign tasks; never elsewhere, and never team members", async () => {
    const t = await call("POST", `/workspace/projects/${id.site}/tasks`, tok.pam, { title: "Hero section", description: "Build it", assigneeId: id.tina, priority: "high", dueOn: "2027-02-01" });
    expect(t.status, JSON.stringify(t.json)).toBe(201);
    id.task = t.json.id;
    expect((await call("POST", `/workspace/projects/${id.app}/tasks`, tok.pam, { title: "Not mine" })).status).toBe(404);
    expect((await call("POST", `/workspace/projects/${id.site}/tasks`, tok.tina, { title: "Self-assigned" })).status).toBe(403);
    const other = await call("POST", `/workspace/projects/${id.film}/tasks`, tok.admin, { title: "Colour grade", assigneeId: id.uma });
    id.umaTask = other.json.id;
    // Clients cannot be assigned tasks.
    expect((await call("POST", `/workspace/projects/${id.site}/tasks`, tok.pam, { title: "x", assigneeId: id.ana })).status).toBe(400);
    expect((await notifications(tok.tina)).some((n) => n.type === "workspace.task.assigned" && n.data?.link === `#/tasks/${id.task}`)).toBe(true);
  });

  it("shows team members only their own tasks and the projects of those tasks", async () => {
    expect((await call("GET", "/workspace/tasks", tok.tina)).json.map((t: Json) => t.id)).toEqual([id.task]);
    expect((await call("GET", `/workspace/tasks/${id.umaTask}`, tok.tina)).status).toBe(404);
    expect((await call("GET", "/workspace/projects", tok.tina)).json.map((p: Json) => p.id)).toEqual([id.site]);
    expect((await call("GET", "/workspace/tasks", tok.pam)).json.map((t: Json) => t.id).sort()).toEqual([id.task, id.umaTask].sort());
  });

  it("runs the task flow: start, submit, revision with a reason, resubmit, approve", async () => {
    expect((await call("POST", `/workspace/tasks/${id.task}/status`, tok.tina, { status: "completed" })).status).toBe(403);
    expect((await call("POST", `/workspace/tasks/${id.task}/status`, tok.tina, { status: "in_progress" })).json.status).toBe("in_progress");
    expect((await call("POST", `/workspace/tasks/${id.task}/status`, tok.uma, { status: "in_progress" })).status).toBe(404);
    expect((await call("POST", `/workspace/tasks/${id.task}/comments`, tok.tina, { body: "Question on fonts" })).status).toBe(201);
    expect((await call("POST", `/workspace/tasks/${id.task}/submit`, tok.tina, { note: "First pass" })).json.status).toBe("in_review");
    expect((await notifications(tok.pam)).some((n) => n.type === "workspace.task.submitted")).toBe(true);
    expect((await call("POST", `/workspace/tasks/${id.task}/review`, tok.tina, { decision: "approve" })).status).toBe(403);
    expect((await call("POST", `/workspace/tasks/${id.task}/review`, tok.pam, { decision: "revise" })).status).toBe(400);
    expect((await call("POST", `/workspace/tasks/${id.task}/review`, tok.pam, { decision: "revise", note: "Tighter spacing" })).json.status).toBe("revision_needed");
    expect((await notifications(tok.tina)).some((n) => n.type === "workspace.task.revision_requested")).toBe(true);
    expect((await call("POST", `/workspace/tasks/${id.task}/status`, tok.tina, { status: "in_progress" })).status).toBe(200);
    expect((await call("POST", `/workspace/tasks/${id.task}/submit`, tok.tina, { note: "Fixed" })).status).toBe(200);
    const done = await call("POST", `/workspace/tasks/${id.task}/review`, tok.pam, { decision: "approve", note: "Great" });
    expect(done.json).toMatchObject({ status: "completed" });
    expect(done.json.completedAt).toBeTruthy();
    const detail = await call("GET", `/workspace/tasks/${id.task}`, tok.tina);
    expect(detail.json.comments.map((c: Json) => c.kind)).toEqual(["comment", "submission", "revision_request", "submission", "approval"]);
    expect((await call("PATCH", `/workspace/tasks/${id.task}`, tok.tina, { title: "Renamed" })).status).toBe(403);
  });

  // ── Files ──────────────────────────────────────────────────────────────────

  it("keeps internal files internal, shares client files explicitly, and checks every download", async () => {
    const internal = await upload(id.site, tok.tina, "draft.txt", "internal draft", { taskId: id.task });
    expect(internal.status, JSON.stringify(internal.json)).toBe(201);
    id.internalFile = internal.json.id;
    expect((await upload(id.site, tok.tina, "leak.txt", "x", { visibility: "client" })).status).toBe(403);
    expect((await upload(id.app, tok.tina, "elsewhere.txt", "x")).status).toBe(404);
    const shared = await upload(id.site, tok.pam, "brief.txt", "client brief", { visibility: "client", description: "Reference" });
    expect(shared.status).toBe(201);
    id.clientFile = shared.json.id;

    expect((await call("GET", `/workspace/files?projectId=${id.site}`, tok.ana)).json.map((f: Json) => f.id)).toEqual([id.clientFile]);
    expect((await call("GET", `/workspace/files/${id.internalFile}/download`, tok.ana)).status).toBe(404);
    const dl = await call("GET", `/workspace/files/${id.clientFile}/download`, tok.ana);
    expect(dl.status).toBe(200);
    expect(dl.body).toBe("client brief");
    expect(String(dl.headers["content-disposition"])).toContain("attachment");
    expect((await call("GET", `/workspace/files/${id.clientFile}/download`, tok.gus)).status).toBe(404);
    expect((await call("GET", `/workspace/files/${id.internalFile}/download`, tok.uma)).status).toBe(404);
    expect((await call("GET", `/workspace/files/${id.internalFile}/download`, tok.tina)).body).toBe("internal draft");
    // Core's own file routes are closed to Workspace roles: no way around the checks above.
    const coreId = (await withOwner((c) => c.query(`select core_file_id from workspace_files where id = $1`, [id.internalFile]))).rows[0].core_file_id;
    expect((await call("GET", `/files/${coreId}`, tok.tina)).status).toBe(403);
    expect([403, 404]).toContain((await call("GET", `/files/${coreId}`, tok.ana)).status); // not even in her tenant
    expect((await call("DELETE", `/files/${coreId}`, tok.tina)).status).toBe(403);
    // Only the manager decides who sees a file.
    expect((await call("PATCH", `/workspace/files/${id.internalFile}`, tok.tina, { visibility: "client" })).status).toBe(403);
  });

  // ── Deliverables ───────────────────────────────────────────────────────────

  it("publishes deliverables explicitly; clients see and download them only once published, and answer", async () => {
    const d = await call("POST", `/workspace/projects/${id.site}/deliverables`, tok.pam, { title: "Home page design" });
    expect(d.status).toBe(201);
    id.deliverable = d.json.id;
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/publish`, tok.pam)).status).toBe(400); // no version yet
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/versions`, tok.pam, { fileId: id.internalFile, note: "v1" })).status).toBe(201);
    expect((await call("GET", "/workspace/deliverables", tok.ana)).json).toEqual([]);
    expect((await call("GET", `/workspace/deliverables/${id.deliverable}`, tok.ana)).status).toBe(404);
    expect((await call("GET", `/workspace/files/${id.internalFile}/download`, tok.ana)).status).toBe(404);
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/publish`, tok.tina)).status).toBe(403);
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/publish`, tok.pam)).status).toBe(200);
    expect((await notifications(tok.ana)).some((n) => n.type === "workspace.deliverable.published")).toBe(true);

    const seen = await call("GET", `/workspace/deliverables/${id.deliverable}`, tok.ana);
    expect(seen.json).toMatchObject({ title: "Home page design", state: "awaiting_feedback", canManage: false });
    expect((await call("GET", `/workspace/files/${id.internalFile}/download`, tok.ana)).body).toBe("internal draft");
    expect((await call("GET", `/workspace/deliverables/${id.deliverable}`, tok.gus)).status).toBe(404);
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/feedback`, tok.ana, { decision: "changes_requested" })).status).toBe(400);
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/feedback`, tok.ana, { decision: "changes_requested", body: "Bigger logo" })).status).toBe(201);
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/feedback`, tok.gus, { decision: "approved" })).status).toBe(404);
    expect((await notifications(tok.pam)).some((n) => n.type === "workspace.deliverable.feedback")).toBe(true);
    expect((await call("GET", `/workspace/deliverables/${id.deliverable}`, tok.pam)).json.state).toBe("changes_requested");
    // A new version resets the state; the client approves it.
    await call("POST", `/workspace/deliverables/${id.deliverable}/versions`, tok.pam, { linkUrl: "https://acme.test/preview", note: "v2" });
    expect((await call("GET", `/workspace/deliverables/${id.deliverable}`, tok.ana)).json.state).toBe("awaiting_feedback");
    await call("POST", `/workspace/deliverables/${id.deliverable}/feedback`, tok.ana, { decision: "approved" });
    expect((await call("GET", `/workspace/deliverables/${id.deliverable}`, tok.ana)).json.state).toBe("approved");
    // Team members cannot give client feedback.
    expect((await call("POST", `/workspace/deliverables/${id.deliverable}/feedback`, tok.tina, { decision: "approved" })).status).toBe(403);
  });

  // ── Client isolation from internal work ────────────────────────────────────

  it("never shows clients tasks, internal comments or internal updates", async () => {
    expect((await call("GET", "/workspace/tasks", tok.ana)).status).toBe(403);
    expect((await call("GET", `/workspace/tasks/${id.task}`, tok.ana)).status).toBe(403);
    expect(JSON.stringify((await call("GET", `/workspace/projects/${id.site}`, tok.ana)).json)).not.toContain("Tighter spacing");
    // And in the database itself, as the restricted role in the client's context.
    const rows = await asApp({ organizationId: id.acmeOrg, userId: id.ana }, async (c) => ({
      tasks: (await c.query("select count(*)::int as n from workspace_tasks")).rows[0].n,
      comments: (await c.query("select count(*)::int as n from workspace_task_comments")).rows[0].n,
      internalFiles: (await c.query("select count(*)::int as n from workspace_files where visibility = 'internal'")).rows[0].n,
    }));
    expect(rows).toEqual({ tasks: 0, comments: 0, internalFiles: 0 });
    // A client cannot rewrite a request's status directly in the database either.
    const blocked = await asApp({ organizationId: id.acmeOrg, userId: id.ana }, async (c) => {
      await c.query(`insert into workspace_requests (id, organization_id, project_id, kind, title, created_by) values ('wrq_test', $1, $2, 'project', 't', $3)`, [id.acmeOrg, id.site, id.ana]);
      return (await c.query(`update workspace_requests set status = 'approved' where id = 'wrq_test'`)).rowCount;
    });
    expect(blocked).toBe(0);
  });

  // ── Client requests ────────────────────────────────────────────────────────

  it("takes client requests, reviews them, and converts one into a task only when asked", async () => {
    const r = await call("POST", "/workspace/requests", tok.ana, { kind: "project", projectId: id.site, title: "Add a blog", body: "Monthly posts" });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    id.request = r.json.id;
    expect((await call("POST", "/workspace/requests", tok.ana, { kind: "project", projectId: id.app, title: "Not ours" })).status).toBe(404);
    expect((await call("GET", "/workspace/requests", tok.gus)).json).toEqual([]);
    expect((await call("GET", "/workspace/requests", tok.pam)).json.map((x: Json) => x.id)).toContain(id.request);
    expect((await notifications(tok.pam)).some((n) => n.type === "workspace.request.submitted")).toBe(true);
    expect((await call("POST", `/workspace/requests/${id.request}/review`, tok.ana, { status: "approved" })).status).toBe(403);
    expect((await call("POST", `/workspace/requests/${id.request}/review`, tok.pam, { status: "under_review", note: "Looking at it" })).json.status).toBe("under_review");
    // Still no task: converting is a decision.
    expect((await call("GET", "/workspace/tasks", tok.pam)).json.some((t: Json) => t.title === "Add a blog")).toBe(false);
    const conv = await call("POST", `/workspace/requests/${id.request}/convert`, tok.pam, { assigneeId: id.tina });
    expect(conv.status, JSON.stringify(conv.json)).toBe(201);
    expect(conv.json).toMatchObject({ status: "converted" });
    expect((await call("GET", "/workspace/requests", tok.ana)).json.find((x: Json) => x.id === id.request).status).toBe("converted");

    const ns = await call("POST", "/workspace/requests", tok.ana, { kind: "new_service", title: "A brand film" });
    expect(ns.status).toBe(201);
    expect((await call("POST", `/workspace/requests/${ns.json.id}/review`, tok.pam, { status: "approved" })).status).toBeGreaterThanOrEqual(403);
    expect((await call("POST", `/workspace/requests/${ns.json.id}/review`, tok.admin, { status: "approved" })).json.status).toBe("approved");
    expect((await notifications(tok.ana)).some((n) => n.type === "workspace.request.reviewed")).toBe(true);
  });

  // ── Dashboards ─────────────────────────────────────────────────────────────

  it("gives each role its own dashboard from its own rows", async () => {
    const admin = await call("GET", "/workspace/overview", tok.admin);
    expect(admin.json).toMatchObject({ companies: 2 });
    expect(admin.json.tasks).toBeTruthy();
    const pm = await call("GET", "/workspace/dashboard", tok.pam);
    expect(pm.json.kind).toBe("internal");
    expect(pm.json.projects.map((p: Json) => p.id).sort()).toEqual([id.film, id.site].sort());
    const tina = await call("GET", "/workspace/dashboard", tok.tina);
    expect(tina.json.myTasks.map((t: Json) => t.title)).toEqual(["Add a blog"]);
    const ana = await call("GET", "/workspace/dashboard", tok.ana);
    expect(ana.json.kind).toBe("client");
    expect(ana.json.projects.map((p: Json) => p.id).sort()).toEqual([id.film, id.site].sort());
    expect(JSON.stringify(ana.json)).not.toContain("Hero section");
    expect((await call("GET", "/workspace/overview", tok.pam)).status).toBe(403);
  });
});
