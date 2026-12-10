import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestingModule } from "@nestjs/testing";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { IdentityService } from "@core/identity/application/identity-service.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";
import { asSystem, asUser, createMfmTestApp, get, hasTestDb, seedOrg, type SeededOrg } from "@mfm/mfm/tests/helpers.js";

const suite = hasTestDb ? describe : describe.skip;
const ORIGIN = "https://app.test"; // the test config's appUrl
const PASSWORD = "correct horse battery staple";

suite("MFM session: sign-in, cookie, CSRF, rotation, limits", () => {
  let moduleRef: TestingModule;
  let http: NestFastifyApplication;
  let org: SeededOrg;
  let ownerEmail: string;
  let seq = 0;

  const call = (method: "GET" | "POST", url: string, opts: { body?: unknown; cookie?: string; csrf?: boolean; origin?: string | null; bearer?: string } = {}) =>
    http.getHttpAdapter().getInstance().inject({
      method,
      url,
      headers: {
        "content-type": "application/json",
        ...(opts.origin === null ? {} : { origin: opts.origin ?? ORIGIN }),
        ...(opts.cookie ? { cookie: opts.cookie } : {}),
        ...(opts.csrf ? { "x-auric-csrf": "1" } : {}),
        ...(opts.bearer ? { authorization: `Bearer ${opts.bearer}` } : {}),
      },
      ...(opts.body !== undefined ? { payload: JSON.stringify(opts.body) } : {}),
    });
  const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"] ?? "");
  const pair = (setCookie: string) => setCookie.split(";")[0]!;

  const newUser = async (label: string) => {
    const email = `${label}+${Date.now()}-${seq++}@mfm.test`;
    const user = await get<IdentityService>(moduleRef, IdentityService).register({ email, password: PASSWORD, displayName: label });
    return { id: user.id, email };
  };
  const addTo = async (target: SeededOrg, userId: string, role?: string) => {
    await asUser(target.ownerId, target.orgId, () => get<OrganizationService>(moduleRef, OrganizationService).addMember({ organizationId: target.orgId, userId, actorId: target.ownerId }));
    if (role) await asSystem(() => get<RbacService>(moduleRef, RbacService).assignRole(userId, role, target.ownerId, target.orgId));
  };

  beforeAll(async () => {
    const app = await createMfmTestApp({ http: true });
    moduleRef = app;
    http = app.http;
    // An owner with a known email, in exactly one organization.
    const owner = await newUser("owner");
    ownerEmail = owner.email;
    const o = await get<OrganizationService>(moduleRef, OrganizationService).createOrganization({ name: "MFM", createdBy: owner.id });
    await asSystem(() => get<RbacService>(moduleRef, RbacService).assignRole(owner.id, "mfm_owner", owner.id, o.id));
    org = { orgId: o.id, ownerId: owner.id };
  }, 120_000);

  afterAll(async () => {
    await http?.close();
  });

  it("signs in, puts the refresh token only in a host-only httpOnly cookie, and returns the access token", async () => {
    const res = await call("POST", "/api/mfm/auth/sign-in", { body: { email: ownerEmail, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accessToken).toBeTypeOf("string");
    expect(body.refreshToken).toBeUndefined();
    expect(body.organizationId).toBe(org.orgId);
    expect(body.permissions).toContain("publish:mfm_article");
    const c = cookieOf(res);
    expect(c).toMatch(/^__Host-mfm_rt=/);
    for (const flag of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) expect(c).toContain(flag);
    expect(c).not.toMatch(/Domain=/i);
    expect(res.headers["cache-control"]).toBe("no-store");

    const me = await call("GET", "/api/mfm/auth/me", { bearer: body.accessToken });
    expect(me.json().organizationId).toBe(org.orgId);
    expect((await call("GET", "/api/mfm/auth/me")).statusCode).toBe(401);
  });

  it("requires the CSRF header and an allowed origin on cookie endpoints", async () => {
    const signin = await call("POST", "/api/mfm/auth/sign-in", { body: { email: ownerEmail, password: PASSWORD } });
    const cookie = pair(cookieOf(signin));
    expect((await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie })).statusCode).toBe(403);
    expect((await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie, csrf: true, origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await call("POST", "/api/mfm/auth/sign-in", { body: { email: ownerEmail, password: PASSWORD }, origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie, csrf: true })).statusCode).toBe(200);
  });

  it("rotates the cookie on refresh and kills the whole session when an old cookie is reused", async () => {
    const signin = await call("POST", "/api/mfm/auth/sign-in", { body: { email: ownerEmail, password: PASSWORD } });
    const first = pair(cookieOf(signin));
    const r1 = await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie: first, csrf: true });
    expect(r1.statusCode).toBe(200);
    const second = pair(cookieOf(r1));
    expect(second).not.toBe(first);
    // Replaying the first (already rotated) cookie looks like theft: rejected, and the cookie is cleared...
    const replay = await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie: first, csrf: true });
    expect(replay.statusCode).toBe(401);
    expect(cookieOf(replay)).toContain("Max-Age=0");
    // ...and the legitimate newer session is revoked too.
    expect((await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie: second, csrf: true })).statusCode).toBe(401);
  });

  it("signs out: clears the cookie and the session can no longer refresh", async () => {
    const signin = await call("POST", "/api/mfm/auth/sign-in", { body: { email: ownerEmail, password: PASSWORD } });
    const cookie = pair(cookieOf(signin));
    const out = await call("POST", "/api/mfm/auth/sign-out", { body: {}, cookie, csrf: true });
    expect(out.statusCode).toBe(204);
    expect(cookieOf(out)).toContain("Max-Age=0");
    expect((await call("POST", "/api/mfm/auth/refresh", { body: {}, cookie, csrf: true })).statusCode).toBe(401);
  });

  it("refuses members without MFM workspace access", async () => {
    const outsider = await newUser("noaccess");
    await addTo(org, outsider.id); // a member, but no MFM role
    const res = await call("POST", "/api/mfm/auth/sign-in", { body: { email: outsider.email, password: PASSWORD } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error?.code ?? res.json().code).toBe("mfm.auth.no_access");
    expect(cookieOf(res)).toBe("");
  });

  it("asks users in several organizations to pick one, then signs in to that one", async () => {
    const multi = await newUser("multi");
    await addTo(org, multi.id, "mfm_editor");
    const second = await seedOrg(moduleRef, "Second agency");
    await addTo(second, multi.id, "mfm_viewer");
    const ask = await call("POST", "/api/mfm/auth/sign-in", { body: { email: multi.email, password: PASSWORD } });
    expect(ask.statusCode).toBe(200);
    expect(ask.json().chooseOrganization).toBe(true);
    expect(ask.json().organizations).toHaveLength(2);
    expect(cookieOf(ask)).toBe("");
    const ok = await call("POST", "/api/mfm/auth/sign-in", { body: { email: multi.email, password: PASSWORD, organizationId: second.orgId } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().organizationId).toBe(second.orgId);
    expect(ok.json().permissions).not.toContain("create:mfm_article");
  });

  it("rate-limits repeated failed sign-ins for one email", async () => {
    const victim = await newUser("target");
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await call("POST", "/api/mfm/auth/sign-in", { body: { email: victim.email, password: "wrong password" } })).statusCode);
    expect(codes.slice(0, 8).every((c) => c === 401)).toBe(true);
    expect(codes.slice(8)).toEqual([429, 429]);
    // Even the right password is refused while limited: no password check runs at all.
    expect((await call("POST", "/api/mfm/auth/sign-in", { body: { email: victim.email, password: PASSWORD } })).statusCode).toBe(429);
  });

  it("answers forgot-password the same way whether or not the account exists", async () => {
    const a = await call("POST", "/api/mfm/auth/password/forgot", { body: { email: ownerEmail } });
    const b = await call("POST", "/api/mfm/auth/password/forgot", { body: { email: "nobody@mfm.test" } });
    expect(a.statusCode).toBe(204);
    expect(b.statusCode).toBe(204);
  });
});
