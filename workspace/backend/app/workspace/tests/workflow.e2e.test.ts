import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { hasWorkspaceTestDb, prepareDatabase, withOwner } from "./db-harness.js";

/**
 * AURIC Workspace v2, end to end over real HTTP (real login, real JWTs, the email-verification gate on) against the
 * real database as the restricted application role. Covers the whole product: companies, invitations, the team,
 * projects, assignments, progress, milestones, updates, and who can see what.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const PASSWORD = "a-long-test-passphrase-1";
const stamp = Date.now();
const email = (n: string) => `${n}.${stamp}@e2e.test`;

describe.skipIf(!hasWorkspaceTestDb)("AURIC Workspace v2 over HTTP", () => {
  let app: NestFastifyApplication;
  let auricOrg = "";
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};

  async function call(method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token?: string, body?: unknown) {
    const res = await app.inject({
      method,
      url: `/api${url}`,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { payload: JSON.stringify(body) } : {}),
    });
    return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json };
  }
  async function login(name: string, who: string, organizationId?: string) {
    const r = await call("POST", "/auth/login", undefined, { email: email(who), password: PASSWORD, ...(organizationId ? { organizationId } : {}) });
    expect(r.status, `login ${who}: ${JSON.stringify(r.json)}`).toBe(201);
    tok[name] = r.json.tokens.accessToken;
    return r.json;
  }
  async function accept(token: string) {
    const r = await call("POST", `/workspace/invitations/${token}/accept`, undefined, { password: PASSWORD });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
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

  it("signs the administrator in to the admin side", async () => {
    id.admin = (await login("admin", "admin", auricOrg)).user.id;
    expect((await call("GET", "/workspace/context", tok.admin)).json).toMatchObject({ role: "admin", organizationName: "AURIC" });
  });

  it("creates companies and invites their users, who activate with their own password", async () => {
    for (const [key, name] of [["acme", "Acme"], ["globex", "Globex"]] as const) {
      const c = await call("POST", "/workspace/companies", tok.admin, { name, website: `https://${key}.test`, contactEmail: `hello@${key}.test` });
      expect(c.status, JSON.stringify(c.json)).toBe(201);
      id[key] = c.json.id;
      id[`${key}Org`] = c.json.clientOrganizationId;
    }
    const inv = await call("POST", `/workspace/companies/${id.acme}/users`, tok.admin, { name: "Ana Acme", email: email("ana") });
    expect(inv.status, JSON.stringify(inv.json)).toBe(201);
    expect(inv.json.invite.token).toBeTruthy();
    id.ana = inv.json.userId;

    // Before accepting, the account cannot sign in.
    expect((await call("POST", "/auth/login", undefined, { email: email("ana"), password: PASSWORD })).status).toBe(401);
    const look = await call("GET", `/workspace/invitations/${inv.json.invite.token}`);
    expect(look.json).toMatchObject({ email: email("ana"), name: "Ana Acme", organizationName: "Acme", role: "client_user" });
    expect((await call("POST", `/workspace/invitations/${inv.json.invite.token}/accept`, undefined, { password: "short" })).status).toBe(400);
    await accept(inv.json.invite.token);
    // A link works once.
    expect((await call("POST", `/workspace/invitations/${inv.json.invite.token}/accept`, undefined, { password: PASSWORD })).status).toBe(409);
    await login("ana", "ana");
    expect((await call("GET", "/workspace/context", tok.ana)).json).toMatchObject({ role: "client", organizationName: "Acme" });

    const g = await call("POST", `/workspace/companies/${id.globex}/users`, tok.admin, { name: "Gus Globex", email: email("gus") });
    await accept(g.json.invite.token);
    await login("gus", "gus");

    // The same email cannot be invited twice.
    expect((await call("POST", `/workspace/companies/${id.globex}/users`, tok.admin, { name: "Again", email: email("ana") })).status).toBe(409);
  });

  it("invites team members and admins, and only admins manage people", async () => {
    const t = await call("POST", "/workspace/team", tok.admin, { name: "Tom Team", email: email("tom"), role: "team_member" });
    expect(t.status, JSON.stringify(t.json)).toBe(201);
    id.tom = t.json.userId;
    await accept(t.json.invite.token);
    await login("tom", "tom");
    expect((await call("GET", "/workspace/context", tok.tom)).json).toMatchObject({ role: "team" });

    const u = await call("POST", "/workspace/team", tok.admin, { name: "Uma Unassigned", email: email("uma"), role: "team_member" });
    id.uma = u.json.userId;
    await accept(u.json.invite.token);
    await login("uma", "uma");

    for (const t2 of [tok.tom, tok.ana]) {
      expect((await call("GET", "/workspace/companies", t2)).status).toBe(403);
      expect((await call("GET", "/workspace/team", t2)).status).toBe(403);
      expect((await call("POST", "/workspace/team", t2, { name: "X", email: email("x"), role: "workspace_admin" })).status).toBe(403);
      expect((await call("GET", "/workspace/overview", t2)).status).toBe(403);
    }
    const team = await call("GET", "/workspace/team", tok.admin);
    expect(team.json.map((m: Json) => m.email)).toEqual(expect.arrayContaining([email("admin"), email("tom"), email("uma")]));
  });

  it("creates projects for companies and assigns the team", async () => {
    const p = await call("POST", "/workspace/projects", tok.admin, { companyId: id.acme, name: "Acme website", description: "New site", overview: "• Fast\n• Bilingual", status: "in_progress", progressPct: 40, startOn: "2026-10-01", dueOn: "2027-01-15" });
    expect(p.status, JSON.stringify(p.json)).toBe(201);
    id.acmeProject = p.json.id;
    const q = await call("POST", "/workspace/projects", tok.admin, { companyId: id.globex, name: "Globex film", kind: "video" });
    id.globexProject = q.json.id;

    expect((await call("POST", `/workspace/projects/${id.acmeProject}/team`, tok.admin, { userId: id.tom, responsibility: "Lead developer" })).status).toBe(201);
    // Clients cannot be put on a team.
    expect((await call("POST", `/workspace/projects/${id.acmeProject}/team`, tok.admin, { userId: id.ana, responsibility: "x" })).status).toBe(400);
    expect((await call("POST", `/workspace/projects/${id.acmeProject}/milestones`, tok.admin, { title: "Design approved", dueOn: "2026-11-01" })).status).toBe(201);
    const m2 = await call("POST", `/workspace/projects/${id.acmeProject}/milestones`, tok.admin, { title: "Launch", dueOn: "2027-01-10" });
    expect((await call("PATCH", `/workspace/projects/milestones/${m2.json.id}`, tok.admin, { done: true })).json.completedAt).toBeTruthy();

    const all = await call("GET", "/workspace/projects", tok.admin);
    expect(all.json.map((x: Json) => x.name).sort()).toEqual(["Acme website", "Globex film"]);
    expect(all.json.find((x: Json) => x.id === id.acmeProject)).toMatchObject({ companyName: "Acme", progressPct: 40, status: "in_progress" });
  });

  it("shows team members only their assigned projects, read-only, with internal updates they can post", async () => {
    const mine = await call("GET", "/workspace/projects", tok.tom);
    expect(mine.json.map((x: Json) => x.id)).toEqual([id.acmeProject]);
    expect((await call("GET", `/workspace/projects/${id.globexProject}`, tok.tom)).status).toBe(404);
    expect((await call("GET", "/workspace/projects", tok.uma)).json).toEqual([]);
    expect((await call("PATCH", `/workspace/projects/${id.acmeProject}`, tok.tom, { progressPct: 99 })).status).toBe(403);

    const internal = await call("POST", `/workspace/projects/${id.acmeProject}/updates`, tok.tom, { title: "Hosting note", body: "Staging DB was reset.", visibleToClient: false });
    expect(internal.status, JSON.stringify(internal.json)).toBe(201);
    // v3: team members cannot share updates with the client; that is for the project's manager or an admin.
    const refused = await call("POST", `/workspace/projects/${id.acmeProject}/updates`, tok.tom, { title: "Home page live on staging", body: "Have a look.", visibleToClient: true });
    expect(refused.status).toBe(400);
    const shared = await call("POST", `/workspace/projects/${id.acmeProject}/updates`, tok.admin, { title: "Home page live on staging", body: "Have a look.", visibleToClient: true });
    expect(shared.status).toBe(201);
    // Not on their projects: the database refuses.
    expect((await call("POST", `/workspace/projects/${id.globexProject}/updates`, tok.tom, { title: "x", body: "y" })).status).toBeGreaterThanOrEqual(400);
  });

  it("shows clients their own company's projects with client-visible updates only", async () => {
    const list = await call("GET", "/workspace/projects", tok.ana);
    expect(list.json.map((x: Json) => x.id)).toEqual([id.acmeProject]);
    const detail = await call("GET", `/workspace/projects/${id.acmeProject}`, tok.ana);
    expect(detail.json).toMatchObject({ name: "Acme website", progressPct: 40, description: "New site" });
    expect(detail.json.team).toEqual([{ userId: id.tom, name: "Tom Team", responsibility: "Lead developer" }]);
    expect(detail.json.updates.map((u: Json) => u.title)).toEqual(["Home page live on staging"]);
    expect(JSON.stringify(detail.json)).not.toContain("Staging DB was reset");
    expect(detail.json.milestones).toHaveLength(2);

    expect((await call("GET", `/workspace/projects/${id.globexProject}`, tok.ana)).status).toBe(404);
    expect((await call("GET", "/workspace/projects", tok.gus)).json.map((x: Json) => x.id)).toEqual([id.globexProject]);
    expect((await call("POST", "/workspace/projects", tok.ana, { companyId: id.acme, name: "Mine" })).status).toBe(403);
    expect((await call("POST", `/workspace/projects/${id.acmeProject}/updates`, tok.ana, { title: "x", body: "y" })).status).toBe(403);
  });

  it("lets the admin change status and progress; completing sets 100%", async () => {
    const r = await call("PATCH", `/workspace/projects/${id.acmeProject}`, tok.admin, { progressPct: 75, status: "on_hold" });
    expect(r.json).toMatchObject({ progressPct: 75, status: "on_hold" });
    const done = await call("PATCH", `/workspace/projects/${id.globexProject}`, tok.admin, { status: "completed" });
    expect(done.json).toMatchObject({ status: "completed", progressPct: 100 });
    expect((await call("PATCH", `/workspace/projects/${id.acmeProject}`, tok.admin, { progressPct: 120 })).status).toBe(400);
  });

  it("gives the admin a dashboard across every company", async () => {
    const o = await call("GET", "/workspace/overview", tok.admin);
    expect(o.status).toBe(200);
    expect(o.json).toMatchObject({ companies: 2, projects: { onHold: 1, completed: 1 } });
    expect(o.json.teamMembers).toBeGreaterThanOrEqual(3);
    expect(o.json.latestUpdates.map((u: Json) => u.title)).toContain("Hosting note");
    const companies = await call("GET", "/workspace/companies", tok.admin);
    expect(companies.json.find((c: Json) => c.name === "Acme")).toMatchObject({ projects: 1, users: 1 });
    const acme = await call("GET", `/workspace/companies/${id.acme}`, tok.admin);
    expect(acme.json.users.map((u: Json) => u.email)).toEqual([email("ana")]);
  });

  it("deactivates and reactivates accounts, and removing someone from a project hides it", async () => {
    expect((await call("PATCH", `/workspace/team/${id.tom}`, tok.admin, { active: false })).status).toBe(200);
    expect((await call("POST", "/auth/login", undefined, { email: email("tom"), password: PASSWORD })).status).toBe(401);
    // The old session's data access ends too (the database checks the account is active).
    expect((await call("GET", "/workspace/projects", tok.tom)).json).toEqual([]);
    expect((await call("PATCH", `/workspace/team/${id.tom}`, tok.admin, { active: true })).status).toBe(200);
    await login("tom", "tom");
    expect((await call("GET", "/workspace/projects", tok.tom)).json).toHaveLength(1);

    await call("DELETE", `/workspace/projects/${id.acmeProject}/team/${id.tom}`, tok.admin);
    expect((await call("GET", "/workspace/projects", tok.tom)).json).toEqual([]);
    // An admin cannot lock themselves out.
    expect((await call("PATCH", `/workspace/team/${id.admin}`, tok.admin, { active: false })).status).toBe(400);
  });

  it("promotes a team member to admin, and re-issues an invitation (the old link stops working)", async () => {
    expect((await call("PATCH", `/workspace/team/${id.uma}`, tok.admin, { role: "workspace_admin" })).status).toBe(200);
    await login("uma", "uma");
    expect((await call("GET", "/workspace/context", tok.uma)).json.role).toBe("admin");
    expect((await call("GET", "/workspace/projects", tok.uma)).json).toHaveLength(2);

    const first = await call("POST", `/workspace/companies/${id.acme}/users`, tok.admin, { name: "Ben Acme", email: email("ben") });
    const second = await call("POST", `/workspace/companies/${id.acme}/users/${first.json.userId}/invite`, tok.admin);
    expect(second.status, JSON.stringify(second.json)).toBe(201);
    expect((await call("GET", `/workspace/invitations/${first.json.invite.token}`)).status).toBe(404);
    expect((await call("GET", `/workspace/invitations/${second.json.token}`)).status).toBe(200);
    expect((await call("DELETE", `/workspace/companies/${id.acme}/users/${first.json.userId}`, tok.admin)).status).toBe(204);
  });

  it("keeps companies, notes and invitations away from clients at the database level", async () => {
    await call("PATCH", `/workspace/companies/${id.acme}`, tok.admin, { notes: "Pays on 30 days." });
    const rows = await withOwner((c) => c.query(`select count(*)::int as n from audit_logs where action like 'workspace.%'`));
    expect(rows.rows[0].n).toBeGreaterThan(10);
    for (const t of [tok.ana, tok.gus]) {
      const ctx = (await call("GET", "/workspace/context", t)).json;
      expect(ctx.role).toBe("client");
      const p = await call("GET", "/workspace/projects", t);
      expect(JSON.stringify(p.json)).not.toContain("Pays on 30 days");
    }
  });
});
