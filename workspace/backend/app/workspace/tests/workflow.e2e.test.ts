import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { hasWorkspaceTestDb, prepareDatabase, withOwner } from "./db-harness.js";

/**
 * End-to-end over real HTTP (Fastify inject, real JWTs, real login) against the real database as the
 * restricted application role: AURIC onboards two clients, runs a project, and the client portal and the
 * internal portal each see exactly what they should.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const PASSWORD = "a-long-test-passphrase-1";
const stamp = Date.now();
const email = (n: string) => `${n}.${stamp}@e2e.test`;

describe.skipIf(!hasWorkspaceTestDb)("workspace workflow over HTTP", () => {
  let app: NestFastifyApplication;
  let auricOrgId = "";
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  async function call(method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token?: string, body?: unknown) {
    const res = await app.inject({
      method,
      url: `/api${url}`,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { payload: JSON.stringify(body) } : {}),
    });
    const json = res.body ? (JSON.parse(res.body) as Json) : {};
    return { status: res.statusCode, json };
  }

  async function login(name: string, who: string, organizationId: string) {
    const r = await call("POST", "/auth/login", undefined, { email: email(who), password: PASSWORD, organizationId });
    expect(r.status, `login ${who}`).toBe(201);
    tokens[name] = r.json.tokens.accessToken;
  }

  beforeAll(async () => {
    process.env.AURIC_BOOTSTRAP_ADMIN_EMAIL = email("admin");
    process.env.AURIC_BOOTSTRAP_ADMIN_PASSWORD = PASSWORD;
    await prepareDatabase();

    const { createAuricApp } = await import("@core/http/bootstrap.js");
    const { getConfig } = await import("@core/kernel/config.js");
    const { AppModule } = await import("@workspace/app.module.js");
    const { AppSeedService } = await import("@workspace/seed.js");
    const { WORKER_AUTOSTART } = await import("@core/kernel/tokens.js");
    const { Test } = await import("@nestjs/testing");
    const { FastifyAdapter } = await import("@nestjs/platform-fastify");
    const { configureAuricHttp } = await import("@core/http/bootstrap.js");
    void createAuricApp;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // The real email-verification gate stays ON: provisioned accounts must get past it on their own.
      .overrideProvider(WORKER_AUTOSTART)
      .useValue(false)
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ bodyLimit: 1_048_576 }));
    await configureAuricHttp(app, getConfig());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await app.get(AppSeedService).seed();

    const org = await withOwner((c) => c.query(`select id from organizations where settings->>'workspaceKind' = 'internal'`));
    auricOrgId = org.rows[0].id;

    // Two more AURIC staff: a team member (assigned explicitly later) and a project manager.
    const { AccountsService } = await import("@workspace/workspace/clients/accounts.service.js");
    const { OrganizationService } = await import("@core/organizations/application/organization-service.js");
    const { RbacService } = await import("@core/rbac/application/rbac-service.js");
    const { runAsSystem } = await import("@core/kernel/logging/context.js");
    const accounts = app.get(AccountsService);
    const orgs = app.get(OrganizationService);
    const rbac = app.get(RbacService);
    for (const [who, role] of [["pm", "project_manager"], ["dev", "team_member"]] as const) {
      const u = await accounts.provision({ email: email(who), password: PASSWORD, displayName: who }, null);
      ids[who] = u.id;
      await runAsSystem(async () => {
        await orgs.addMember({ organizationId: auricOrgId, userId: u.id });
        await rbac.assignRole(u.id, role, undefined, auricOrgId);
      });
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it("bootstraps the internal AURIC organization with a working administrator", async () => {
    await login("admin", "admin", auricOrgId);
    const me = await call("GET", "/me", tokens.admin);
    expect(me.status).toBe(200);
  });

  it("onboards two clients as separate organizations and gives staff explicit access", async () => {
    for (const name of ["Acme", "Globex"]) {
      const r = await call("POST", "/workspace/clients", tokens.admin, { name });
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      ids[name] = r.json.id;
      ids[`${name}Org`] = r.json.clientOrganizationId;
    }
    expect(ids.AcmeOrg).not.toBe(ids.GlobexOrg);

    // The client registry exists only in the AURIC organization.
    const list = await call("GET", "/workspace/clients", tokens.admin);
    expect(list.json.map((c: Json) => c.name).sort()).toEqual(["Acme", "Globex"]);

    // Staff are added to Acme explicitly: the PM yes, the developer not yet.
    const add = await call("POST", `/workspace/clients/${ids.Acme}/members`, tokens.admin, { userId: ids.pm, role: "project_manager" });
    expect(add.status, JSON.stringify(add.json)).toBe(201);

    // Client contacts: a new account, with a client role only.
    for (const [who, role, client] of [["acmeAdmin", "client_admin", "Acme"], ["acmeMember", "client_member", "Acme"], ["globexAdmin", "client_admin", "Globex"]] as const) {
      const r = await call("POST", `/workspace/clients/${ids[client]}/members`, tokens.admin, { email: email(who), password: PASSWORD, displayName: who, role });
      expect(r.status, JSON.stringify(r.json)).toBe(201);
      ids[who] = r.json.userId;
    }

    // Audiences never mix: staff can't hold a client role, a client contact can't hold an internal role.
    const bad1 = await call("POST", `/workspace/clients/${ids.Acme}/members`, tokens.admin, { userId: ids.dev, role: "client_admin" });
    expect(bad1.status).toBe(400);
    const bad2 = await call("POST", `/workspace/clients/${ids.Acme}/members`, tokens.admin, { userId: ids.acmeAdmin, role: "project_manager" });
    expect(bad2.status).toBe(400);
  });

  it("keeps each person to the organizations they were given", async () => {
    await login("pmAcme", "pm", ids.AcmeOrg);
    await login("acme", "acmeAdmin", ids.AcmeOrg);
    await login("acmeMember", "acmeMember", ids.AcmeOrg);
    await login("globex", "globexAdmin", ids.GlobexOrg);
    await login("pmAuric", "pm", auricOrgId);

    // A Globex user cannot sign in to Acme, the developer cannot sign in to Acme (no access yet).
    const r1 = await call("POST", "/auth/login", undefined, { email: email("globexAdmin"), password: PASSWORD, organizationId: ids.AcmeOrg });
    expect(r1.status).toBeGreaterThanOrEqual(400);
    const r2 = await call("POST", "/auth/login", undefined, { email: email("dev"), password: PASSWORD, organizationId: ids.AcmeOrg });
    expect(r2.status).toBeGreaterThanOrEqual(400);
  });

  it("tells each person what they are looking at, and lists who can join a project team", async () => {
    const admin = await call("GET", "/workspace/context", tokens.admin);
    expect(admin.json).toMatchObject({ kind: "internal", isStaff: true, organizationName: "AURIC" });
    expect((await call("GET", "/workspace/context", tokens.pmAcme)).json).toMatchObject({ kind: "client", isStaff: true, organizationName: "Acme" });
    expect((await call("GET", "/workspace/context", tokens.acme)).json).toMatchObject({ kind: "client", isStaff: false });

    const members = await call("GET", "/workspace/members", tokens.pmAcme);
    expect(members.status).toBe(200);
    const byEmail = Object.fromEntries(members.json.map((m: Json) => [m.email, m]));
    expect(byEmail[email("pm")]).toMatchObject({ kind: "staff", roles: ["project_manager"] });
    expect(byEmail[email("acmeAdmin")]).toMatchObject({ kind: "client", roles: ["client_admin"] });
    expect(members.json.some((m: Json) => m.email === email("globexAdmin"))).toBe(false);
    expect((await call("GET", "/workspace/members", tokens.acme)).status).toBe(403);
  });

  it("lets an administrator add AURIC staff, and nobody else", async () => {
    const body = { email: email("newstaff"), password: PASSWORD, displayName: "New Staff", role: "team_member" };
    expect((await call("POST", "/workspace/staff", tokens.pmAuric, body)).status).toBe(403);
    // A client administrator holds manage_members in their own organization, so the use case itself refuses it.
    expect((await call("POST", "/workspace/staff", tokens.acme, body)).status).toBe(400);
    expect((await call("POST", "/workspace/staff", tokens.admin, { ...body, role: "client_admin" })).status).toBe(400);
    const made = await call("POST", "/workspace/staff", tokens.admin, body);
    expect(made.status, JSON.stringify(made.json)).toBe(201);

    // They can sign in straight away (provisioned accounts pass the email gate), are staff, and see only what a team member may.
    await login("newStaffAuric", "newstaff", auricOrgId);
    expect((await call("GET", "/workspace/context", tokens.newStaffAuric)).json).toMatchObject({ kind: "internal", isStaff: true });
    expect((await call("GET", "/workspace/clients", tokens.newStaffAuric)).status).toBe(403);
    expect((await call("GET", "/workspace/directory", tokens.newStaffAuric)).status).toBe(403);
    // No access to any client until explicitly given it.
    const noAccess = await call("POST", "/auth/login", undefined, { email: email("newstaff"), password: PASSWORD, organizationId: ids.AcmeOrg });
    expect(noAccess.status).toBeGreaterThanOrEqual(400);
  });

  it("lets staff run a project that the client sees only as published", async () => {
    const p = await call("POST", "/workspace/projects", tokens.pmAcme, { name: "Brand film", kind: "video", summary: "A 60s film", objectives: ["Launch"], dueOn: "2027-03-01" });
    expect(p.status, JSON.stringify(p.json)).toBe(201);
    ids.project = p.json.id;

    // Clients cannot create or edit projects.
    expect((await call("POST", "/workspace/projects", tokens.acme, { name: "Mine" })).status).toBe(403);
    expect((await call("PATCH", `/workspace/projects/${ids.project}`, tokens.acme, { name: "X" })).status).toBe(403);

    const phase = await call("POST", `/workspace/projects/${ids.project}/phases`, tokens.pmAcme, { name: "Production", status: "active" });
    expect(phase.status).toBe(201);
    const ms = await call("POST", `/workspace/projects/${ids.project}/milestones`, tokens.pmAcme, { title: "Rough cut", dueOn: "2027-01-15", phaseId: phase.json.id });
    expect(ms.status).toBe(201);

    const shown = await call("POST", `/workspace/projects/${ids.project}/tasks`, tokens.pmAcme, { title: "Edit scene 1", clientVisible: true });
    const hidden = await call("POST", `/workspace/projects/${ids.project}/tasks`, tokens.pmAcme, { title: "Chase supplier invoice", clientVisible: false });
    expect(shown.status).toBe(201);
    expect(hidden.status).toBe(201);
    ids.shownTask = shown.json.id;

    const clientView = await call("GET", `/workspace/projects/${ids.project}`, tokens.acme);
    expect(clientView.status).toBe(200);
    expect(clientView.json.tasks.map((t: Json) => t.title)).toEqual(["Edit scene 1"]);
    const staffView = await call("GET", `/workspace/projects/${ids.project}`, tokens.pmAcme);
    expect(staffView.json.tasks).toHaveLength(2);

    // Completing a visible task moves progress and writes a client-visible activity entry.
    const done = await call("PATCH", `/workspace/projects/tasks/${ids.shownTask}`, tokens.pmAcme, { completed: true });
    expect(done.status).toBe(200);
    const after = await call("GET", `/workspace/projects/${ids.project}`, tokens.acme);
    expect(after.json.progressPct).toBe(100);

    // The team: the assigned PM shows up; an unassigned staff member cannot be added (no access to Acme).
    expect(after.json.team.map((t: Json) => t.memberRole)).toContain("Project lead");
    const notInOrg = await call("POST", `/workspace/projects/${ids.project}/team`, tokens.pmAcme, { userId: ids.dev, memberRole: "Editor" });
    expect(notInOrg.status).toBe(400);
    expect((await call("POST", `/workspace/clients/${ids.Acme}/members`, tokens.admin, { userId: ids.dev, role: "team_member" })).status).toBe(201);
    const addDev = await call("POST", `/workspace/projects/${ids.project}/team`, tokens.pmAcme, { userId: ids.dev, memberRole: "Editor" });
    expect(addDev.status, JSON.stringify(addDev.json)).toBe(201);
  });

  it("enforces the approval gate for out-of-scope requests", async () => {
    const r = await call("POST", "/workspace/requests", tokens.acme, { projectId: ids.project, type: "extra_service", title: "Add a 15s cut-down", priority: "high" });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json.status).toBe("submitted");
    expect(r.json.approvalState).toBe("pending");
    ids.req = r.json.id;

    // A client cannot triage or decide; staff cannot start work on unapproved scope.
    expect((await call("POST", `/workspace/requests/${ids.req}/triage`, tokens.acme, { scopeImpact: "none" })).status).toBe(403);
    expect((await call("POST", `/workspace/requests/${ids.req}/decision`, tokens.acme, { decision: "approved" })).status).toBe(403);
    expect((await call("POST", `/workspace/requests/${ids.req}/status`, tokens.pmAcme, { status: "in_progress" })).status).toBe(409);

    const triage = await call("POST", `/workspace/requests/${ids.req}/triage`, tokens.pmAcme, { scopeImpact: "confirmed", note: "Not in the original brief" });
    expect(triage.json.status).toBe("in_review");
    expect((await call("POST", `/workspace/requests/${ids.req}/status`, tokens.pmAcme, { status: "in_progress" })).status).toBe(409);

    const decision = await call("POST", `/workspace/requests/${ids.req}/decision`, tokens.pmAcme, { decision: "approved", note: "Quoted separately" });
    expect(decision.status, JSON.stringify(decision.json)).toBe(200);
    expect(decision.json.approvedBy).toBe(ids.pm);
    expect(decision.json.approvedAt).toBeTruthy();

    expect((await call("POST", `/workspace/requests/${ids.req}/status`, tokens.pmAcme, { status: "in_progress" })).status).toBe(200);
    const fin = await call("POST", `/workspace/requests/${ids.req}/status`, tokens.pmAcme, { status: "done" });
    expect(fin.json.status).toBe("done");
    expect((await call("POST", `/workspace/requests/${ids.req}/status`, tokens.pmAcme, { status: "in_review" })).status).toBe(409); // terminal

    const detail = await call("GET", `/workspace/requests/${ids.req}`, tokens.acme);
    expect(detail.json.events.map((e: Json) => e.eventType)).toEqual(["submitted", "triaged", "approved", "status", "status"]);
  });

  it("lets in-scope requests proceed, and records a declined one", async () => {
    const a = await call("POST", "/workspace/requests", tokens.acme, { projectId: ids.project, type: "support", title: "Where is my login?" });
    await call("POST", `/workspace/requests/${a.json.id}/triage`, tokens.pmAcme, { scopeImpact: "none" });
    expect((await call("POST", `/workspace/requests/${a.json.id}/status`, tokens.pmAcme, { status: "in_progress" })).status).toBe(200);

    const b = await call("POST", "/workspace/requests", tokens.acmeMember, { projectId: ids.project, type: "extra_service", title: "Ten more videos" });
    await call("POST", `/workspace/requests/${b.json.id}/triage`, tokens.pmAcme, { scopeImpact: "confirmed" });
    const declined = await call("POST", `/workspace/requests/${b.json.id}/decision`, tokens.pmAcme, { decision: "declined", note: "Out of capacity" });
    expect(declined.json.status).toBe("declined");

    // Only the requester can cancel their own request.
    const c = await call("POST", "/workspace/requests", tokens.acmeMember, { projectId: ids.project, type: "new_task", title: "Oops" });
    expect((await call("POST", `/workspace/requests/${c.json.id}/cancel`, tokens.acme)).status).toBe(403);
    expect((await call("POST", `/workspace/requests/${c.json.id}/cancel`, tokens.acmeMember)).status).toBe(200);
  });

  it("runs the deliverable review: draft, publish, changes, new version, approval", async () => {
    const d = await call("POST", "/workspace/deliverables", tokens.pmAcme, { projectId: ids.project, title: "Film v1", kind: "video", firstVersion: { externalUrl: "https://example.test/cut-1", note: "First cut" } });
    expect(d.status, JSON.stringify(d.json)).toBe(201);
    ids.del = d.json.id;
    expect(d.json.status).toBe("draft");

    // Invisible to the client until published.
    expect((await call("GET", "/workspace/deliverables", tokens.acme)).json).toEqual([]);
    expect((await call("GET", `/workspace/deliverables/${ids.del}`, tokens.acme)).status).toBe(404);
    expect((await call("POST", `/workspace/deliverables/${ids.del}/publish`, tokens.acme)).status).toBe(403);
    expect((await call("POST", `/workspace/deliverables/${ids.del}/decision`, tokens.acme, { decision: "approved" })).status).toBe(404); // a draft does not exist for the client

    const pub = await call("POST", `/workspace/deliverables/${ids.del}/publish`, tokens.pmAcme);
    expect(pub.json.status).toBe("awaiting");
    expect((await call("GET", `/workspace/deliverables/${ids.del}`, tokens.acme)).status).toBe(200);

    // Only a client administrator may decide; asking for changes needs a reason.
    expect((await call("POST", `/workspace/deliverables/${ids.del}/decision`, tokens.acmeMember, { decision: "approved" })).status).toBe(403);
    expect((await call("POST", `/workspace/deliverables/${ids.del}/decision`, tokens.acme, { decision: "changes_requested", comment: "  " })).status).toBe(400);
    const changes = await call("POST", `/workspace/deliverables/${ids.del}/decision`, tokens.acme, { decision: "changes_requested", comment: "Logo too small in the end card" });
    expect(changes.json.status).toBe("changes");
    expect(changes.json.decisions[0].requestId).toBeTruthy();
    const revision = await call("GET", `/workspace/requests/${changes.json.decisions[0].requestId}`, tokens.acme);
    expect(revision.json.type).toBe("revision");
    expect(revision.json.deliverableId).toBe(ids.del);

    // A new version asks for a fresh review; the decision history keeps both rounds.
    const v2 = await call("POST", `/workspace/deliverables/${ids.del}/versions`, tokens.pmAcme, { externalUrl: "https://example.test/cut-2", note: "Bigger logo" });
    expect(v2.json.status).toBe("awaiting");
    expect(v2.json.currentVersion).toBe(2);
    const ok = await call("POST", `/workspace/deliverables/${ids.del}/decision`, tokens.acme, { decision: "approved" });
    expect(ok.json.status).toBe("approved");
    expect(ok.json.decisions.map((x: Json) => [x.version, x.decision, x.decidedBy])).toEqual([
      [1, "changes_requested", ids.acmeAdmin],
      [2, "approved", ids.acmeAdmin],
    ]);
  });

  it("lights the client's sun: core at contract, rays as deliverables ship, and announces a completed sun", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await call("PATCH", `/workspace/projects/${ids.project}`, tokens.pmAcme, { contractSignedOn: today, coreServices: ["media"] });

    // Ray 1: tied to the deliverable the client already approved, a core service, so long and lit.
    const r1 = await call("POST", `/workspace/projects/${ids.project}/milestones`, tokens.pmAcme, { title: "Film delivered", dueOn: today, ray: 1, service: "media", deliverableId: ids.del });
    expect(r1.status, JSON.stringify(r1.json)).toBe(201);
    // Ray 2: no deliverable, lights when completed. Ray 3: tied to a draft the client cannot see.
    const r2 = await call("POST", `/workspace/projects/${ids.project}/milestones`, tokens.pmAcme, { title: "Kick-off", dueOn: today, ray: 2, service: "strategy" });
    await call("PATCH", `/workspace/projects/milestones/${r2.json.id}`, tokens.pmAcme, { completed: true });
    const draft = await call("POST", "/workspace/deliverables", tokens.pmAcme, { projectId: ids.project, title: "Cut-down", kind: "video", firstVersion: { externalUrl: "https://example.test/cutdown" } });
    await call("POST", `/workspace/projects/${ids.project}/milestones`, tokens.pmAcme, { title: "Social cut-down", dueOn: today, ray: 3, deliverableId: draft.json.id });

    // One milestone per ray.
    expect((await call("POST", `/workspace/projects/${ids.project}/milestones`, tokens.pmAcme, { title: "Dup", dueOn: today, ray: 2 })).status).toBe(409);

    const sun = await call("GET", `/workspace/projects/${ids.project}/sun`, tokens.acme);
    expect(sun.status).toBe(200);
    expect(sun.json).toMatchObject({ coreLit: true, raysLit: 2, raysTotal: 3, complete: false });
    expect(sun.json.missionLabel).toMatch(/^MISSION \d{3} — BRAND FILM$/);
    expect(sun.json.rays.map((r: Json) => [r.ray, r.phase, r.lit, r.long])).toEqual([[1, "Dawn", true, true], [2, "Dawn", true, false], [3, "Dawn", false, false]]);
    expect(sun.json.rays[2].deliverable).toBeNull(); // the client does not learn about the draft
    expect(sun.json.nextStep).toMatchObject({ ray: 3 });

    // Ship ray 3, then complete the remaining nine rays: the twelfth lights the sun.
    await call("POST", `/workspace/deliverables/${draft.json.id}/publish`, tokens.pmAcme);
    await call("POST", `/workspace/deliverables/${draft.json.id}/decision`, tokens.acme, { decision: "approved" });
    for (let ray = 4; ray <= 12; ray++) {
      const m = await call("POST", `/workspace/projects/${ids.project}/milestones`, tokens.pmAcme, { title: `Step ${ray}`, dueOn: today, ray });
      await call("PATCH", `/workspace/projects/milestones/${m.json.id}`, tokens.pmAcme, { completed: true });
    }
    const done = await call("GET", `/workspace/projects/${ids.project}/sun`, tokens.acme);
    expect(done.json).toMatchObject({ raysLit: 12, raysTotal: 12, complete: true });
    expect(done.json.rays.map((r: Json) => r.phase)).toEqual(["Dawn", "Dawn", "Dawn", "Rise", "Rise", "Rise", "Noon", "Noon", "Noon", "Radiate", "Radiate", "Radiate"]);
    const activity = await call("GET", `/workspace/projects/${ids.project}/activity`, tokens.acme);
    const texts = activity.json.map((a: Json) => a.text);
    expect(texts.filter((t: string) => t.startsWith("A new sun is lit"))).toHaveLength(1);
    expect(texts.some((t: string) => t.startsWith("Ray 1 lit"))).toBe(false); // ray 1 was already lit when tied, not newly lit
    expect(texts.some((t: string) => t.startsWith("Ray 3 lit"))).toBe(true);

    // Suns list for the client, and Mission Control's directory row for AURIC.
    const suns = await call("GET", "/workspace/suns", tokens.acme);
    expect(suns.json.find((x: Json) => x.projectId === ids.project).complete).toBe(true);
    const dir = await call("GET", "/workspace/directory", tokens.admin);
    expect(dir.json.find((r: Json) => r.projectId === ids.project)).toMatchObject({ raysLit: 12, sunComplete: true, coreLit: true });
  });

  it("shows client-facing updates only after an attributed publish", async () => {
    const u = await call("POST", "/workspace/updates", tokens.pmAcme, { projectId: ids.project, title: "Rough cut is in", body: "Reviewing internally." });
    expect(u.status).toBe(201);
    expect((await call("GET", "/workspace/updates", tokens.acme)).json).toEqual([]);
    expect((await call("POST", `/workspace/updates/${u.json.id}/publish`, tokens.acme)).status).toBe(403);
    expect((await call("POST", "/workspace/updates", tokens.acme, { projectId: ids.project, title: "x", body: "y" })).status).toBe(403);

    // Developers (team members) can draft but not publish.
    await login("devAcme", "dev", ids.AcmeOrg);
    expect((await call("POST", `/workspace/updates/${u.json.id}/publish`, tokens.devAcme)).status).toBe(403);

    const pub = await call("POST", `/workspace/updates/${u.json.id}/publish`, tokens.pmAcme);
    expect(pub.json.publishedBy).toBe(ids.pm);
    const seen = await call("GET", "/workspace/updates", tokens.acme);
    expect(seen.json.map((x: Json) => x.title)).toEqual(["Rough cut is in"]);
    expect((await call("PATCH", `/workspace/updates/${u.json.id}`, tokens.pmAcme, { title: "Edited" })).status).toBe(409);
  });

  it("gives each project one shared conversation, even when asked for at the same time", async () => {
    const asks = await Promise.all([1, 2, 3].map(() => call("POST", `/workspace/projects/${ids.project}/conversation`, tokens.acme)));
    const found = new Set(asks.map((a) => a.json.conversationId));
    expect(asks.every((a) => a.status === 200)).toBe(true);
    expect(found.size).toBe(1);
    const conversationId = [...found][0] as string;

    // The client writes; the project's staff (added to the same thread) read it, and the client's colleague cannot be tricked in.
    const sent = await call("POST", `/conversations/${conversationId}/messages`, tokens.acme, { body: "Can we move the review to Thursday?", clientMessageId: `cm-${stamp}-1` });
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const staffAsk = await call("POST", `/workspace/projects/${ids.project}/conversation`, tokens.pmAcme);
    expect(staffAsk.json.conversationId).toBe(conversationId);
    const read = await call("GET", `/conversations/${conversationId}/messages`, tokens.pmAcme);
    expect(read.json.messages.map((m: Json) => m.body)).toEqual(["Can we move the review to Thursday?"]);

    // Another client sees neither the project nor its thread.
    expect((await call("POST", `/workspace/projects/${ids.project}/conversation`, tokens.globex)).status).toBe(404);
    expect((await call("GET", `/conversations/${conversationId}/messages`, tokens.globex)).status).toBeGreaterThanOrEqual(400);
  });

  it("keeps client data separate between clients", async () => {
    expect((await call("GET", "/workspace/projects", tokens.globex)).json).toEqual([]);
    expect((await call("GET", `/workspace/projects/${ids.project}`, tokens.globex)).status).toBe(404);
    expect((await call("GET", "/workspace/requests", tokens.globex)).json).toEqual([]);
    expect((await call("GET", `/workspace/requests/${ids.req}`, tokens.globex)).status).toBe(404);
    expect((await call("POST", "/workspace/requests", tokens.globex, { projectId: ids.project, type: "support", title: "Peek" })).status).toBe(404);
    expect((await call("GET", `/workspace/deliverables/${ids.del}`, tokens.globex)).status).toBe(404);
  });

  it("keeps internal notes, the client registry and the directory away from clients", async () => {
    const note = await call("POST", "/workspace/internal-notes", tokens.pmAuric, { clientOrganizationId: ids.AcmeOrg, subjectType: "client", subjectId: ids.AcmeOrg, body: "Slow payer, keep invoices tight." });
    expect(note.status, JSON.stringify(note.json)).toBe(201);

    for (const t of ["acme", "acmeMember", "globex"]) {
      expect((await call("GET", "/workspace/internal-notes", tokens[t])).status).toBe(403);
      expect((await call("GET", "/workspace/clients", tokens[t])).status).toBe(403);
      expect((await call("GET", "/workspace/directory", tokens[t])).status).toBe(403);
    }

    // Even staff, while working inside a client organization, cannot reach the notes or write one there.
    const inClient = await call("GET", "/workspace/internal-notes", tokens.pmAcme);
    expect(inClient.json).toEqual([]);
    const write = await call("POST", "/workspace/internal-notes", tokens.pmAcme, { clientOrganizationId: ids.AcmeOrg, subjectType: "client", subjectId: "x", body: "leak" });
    expect(write.status).toBeGreaterThanOrEqual(400);

    // No client-facing payload ever contains the note text.
    for (const path of [`/workspace/projects/${ids.project}`, `/workspace/projects/${ids.project}/activity`, "/workspace/updates", "/workspace/requests"]) {
      const r = await app.inject({ method: "GET", url: `/api${path}`, headers: { authorization: `Bearer ${tokens.acme}` } });
      expect(r.body).not.toContain("Slow payer");
      expect(r.body).not.toContain("supplier invoice");
    }

    const notes = await call("GET", `/workspace/internal-notes?clientOrganizationId=${ids.AcmeOrg}`, tokens.pmAuric);
    expect(notes.json).toHaveLength(1);
  });

  it("gives AURIC a cross-client directory kept in step with the projects", async () => {
    const dir = await call("GET", "/workspace/directory", tokens.pmAuric);
    expect(dir.status).toBe(200);
    expect(dir.json).toHaveLength(1);
    expect(dir.json[0]).toMatchObject({ clientName: "Acme", projectName: "Brand film", progressPct: 100, awaitingReview: 0 });
    // Open: the in-progress support request, nothing awaiting review (the deliverable is approved).
    expect(dir.json[0].openRequests).toBeGreaterThanOrEqual(1);

    // A developer without directory access is refused.
    await login("devAuric", "dev", auricOrgId);
    expect((await call("GET", "/workspace/directory", tokens.devAuric)).status).toBe(403);
    expect((await call("GET", "/workspace/clients", tokens.devAuric)).status).toBe(403);
  });

  it("shows non-administrator staff only the clients they were given", async () => {
    // The administrator also runs a project for Globex; the project manager was only ever added to Acme.
    await login("adminGlobex", "admin", ids.GlobexOrg);
    expect((await call("POST", "/workspace/projects", tokens.adminGlobex, { name: "Globex site", kind: "website" })).status).toBe(201);

    const adminSees = await call("GET", "/workspace/clients", tokens.admin);
    expect(adminSees.json.map((c: Json) => c.name).sort()).toEqual(["Acme", "Globex"]);
    const pmSees = await call("GET", "/workspace/clients", tokens.pmAuric);
    expect(pmSees.json.map((c: Json) => c.name)).toEqual(["Acme"]);
    expect((await call("GET", `/workspace/clients/${ids.Globex}`, tokens.pmAuric)).status).toBe(404);
    expect((await call("GET", `/workspace/clients/${ids.Globex}/members`, tokens.pmAuric)).status).toBe(404);

    const adminDir = await call("GET", "/workspace/directory", tokens.admin);
    expect(adminDir.json.map((r: Json) => r.clientName).sort()).toEqual(["Acme", "Globex"]);
    const pmDir = await call("GET", "/workspace/directory", tokens.pmAuric);
    expect(pmDir.json.map((r: Json) => r.clientName)).toEqual(["Acme"]);

    // Private notes follow the same rule: a note on Globex is invisible to, and not writable by, the Acme-only manager.
    const note = await call("POST", "/workspace/internal-notes", tokens.admin, { clientOrganizationId: ids.GlobexOrg, subjectType: "client", subjectId: ids.GlobexOrg, body: "Globex-only note." });
    expect(note.status).toBe(201);
    const pmNotes = await call("GET", "/workspace/internal-notes", tokens.pmAuric);
    expect(JSON.stringify(pmNotes.json)).not.toContain("Globex-only note.");
    expect((await call("POST", "/workspace/internal-notes", tokens.pmAuric, { clientOrganizationId: ids.GlobexOrg, subjectType: "client", subjectId: "x", body: "sneak" })).status).toBe(404);
    expect((await call("PATCH", `/workspace/internal-notes/${note.json.id}`, tokens.pmAuric, { pinned: true })).status).toBe(404);
  });

  it("attributes significant actions in the audit log", async () => {
    const rows = await withOwner((c) =>
      c.query(`select action, actor_id from audit_logs where action like 'workspace.%' order by created_at`),
    );
    const actions = rows.rows.map((r) => r.action as string);
    for (const a of [
      "workspace.client.created",
      "workspace.project.created",
      "workspace.request.submitted",
      "workspace.request.approved",
      "workspace.request.declined",
      "workspace.deliverable.published",
      "workspace.deliverable.changes_requested",
      "workspace.deliverable.approved",
      "workspace.update.published",
    ]) {
      expect(actions, a).toContain(a);
    }
    // Every user action names its actor; only the system's own bootstrap steps may be unattributed.
    expect(rows.rows.filter((r) => !r.actor_id).every((r) => r.action === "workspace.account.provisioned")).toBe(true);
  });
});
