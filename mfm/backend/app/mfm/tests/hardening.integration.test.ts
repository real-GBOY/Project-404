import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestingModule } from "@nestjs/testing";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { sql } from "kysely";
import { currentExecutor, unitOfWork } from "@core/kernel/db/db.js";
import { IdentityService } from "@core/identity/application/identity-service.js";
import { TeamService } from "@mfm/mfm/team/team-service.js";
import { isAllowedRoute, MfmRouteGuard } from "@mfm/mfm/shared/route-gate.middleware.js";
import type { AuricConfig } from "@core/kernel/config.js";
import type { ExecutionContext } from "@nestjs/common";
import { as, asSystem, createMfmTestApp, get, hasTestDb, seedMember, seedOrg, type SeededOrg } from "./helpers.js";

const suite = hasTestDb ? describe : describe.skip;
const ORIGIN = "https://app.test"; // the test config's appUrl

describe("route allow-list (unit)", () => {
  it("exposes only MFM's routes, health and the local storage driver", () => {
    expect(isAllowedRoute("POST", "/api/mfm/auth/sign-in", false)).toBe(true);
    expect(isAllowedRoute("GET", "/api/public/mfm/mfm/articles", false)).toBe(true);
    expect(isAllowedRoute("GET", "/api/health", false)).toBe(true);
    expect(isAllowedRoute("HEAD", "/api/health", false)).toBe(true);
    expect(isAllowedRoute("PUT", "/api/files/file_1/bytes", false)).toBe(true);
    expect(isAllowedRoute("GET", "/api/files/content/abc", false)).toBe(false); // Core has no such route; MFM serves local files itself

    for (const [m, p] of [
      ["POST", "/api/auth/login"],
      ["POST", "/api/auth/register"],
      ["POST", "/api/auth/refresh"],
      ["POST", "/api/organizations"],
      ["DELETE", "/api/organizations/org_1/members/usr_1"],
      ["POST", "/api/rbac/assignments"],
      ["GET", "/api/audit-logs"],
      ["GET", "/api/notifications"],
      ["GET", "/api/me"],
      ["POST", "/api/files"],
      ["POST", "/api/files/uploads"],
      ["GET", "/api/files/file_1"],
      ["DELETE", "/api/health"],
      ["GET", "/api/mfmx"],
      ["GET", "/api/public/other/x"],
    ] as const) {
      expect(isAllowedRoute(m, p, false), `${m} ${p}`).toBe(false);
    }
    expect(isAllowedRoute("GET", "/api/docs", false)).toBe(false);
    expect(isAllowedRoute("GET", "/api/docs", true)).toBe(true);
  });
});

describe("route guard (defence in depth)", () => {
  const guard = new MfmRouteGuard({ docsEnabled: false } as AuricConfig);
  const ctx = (method: string, url: string) =>
    ({ getType: () => "http", switchToHttp: () => ({ getRequest: () => ({ method, url: "/ignored", raw: { method, url } }) }) }) as unknown as ExecutionContext;

  it("blocks Core routes even when the request target is absolute-form (middleware bypass advisory)", () => {
    expect(() => guard.canActivate(ctx("POST", "http://localhost:3500/api/auth/login"))).toThrow();
    expect(() => guard.canActivate(ctx("POST", "/api/auth/login"))).toThrow();
    expect(guard.canActivate(ctx("POST", "http://localhost:3500/api/mfm/auth/sign-in"))).toBe(true);
    expect(guard.canActivate(ctx("GET", "/api/health"))).toBe(true);
  });
});

suite("hardening: Core routes closed, invite flow, email verification", () => {
  let app: TestingModule & { http: NestFastifyApplication };
  let org: SeededOrg;
  const call = (method: "GET" | "POST" | "DELETE", url: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.http
      .getHttpAdapter()
      .getInstance()
      .inject({ method, url, headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, ...(body !== undefined ? { payload: JSON.stringify(body) } : {}) });

  beforeAll(async () => {
    app = await createMfmTestApp({ http: true });
    org = await seedOrg(app, "MFM Hardening");
  }, 120_000);

  afterAll(async () => {
    await app?.http.close();
  });

  it("answers 404 for Core's own HTTP routes, so nothing bypasses MFM's session, limits or owner protection", async () => {
    const login = await call("POST", "/api/auth/login", { email: "x@y.z", password: "whatever-123" });
    expect(login.statusCode).toBe(404);
    expect(login.json().error.code).toBe("request.invalid");
    expect(login.headers["x-correlation-id"]).toBeTruthy();
    expect((await call("POST", "/api/auth/register", { email: "a@b.c", password: "long-enough-pass" })).statusCode).toBe(404);
    expect((await call("DELETE", `/api/organizations/${org.orgId}/members/${org.ownerId}`)).statusCode).toBe(404);
    expect((await call("GET", "/api/rbac/roles")).statusCode).toBe(404);
    expect((await call("GET", "/api/me")).statusCode).toBe(404);
    // MFM's own routes and health still work.
    expect((await call("GET", "/api/health")).statusCode).toBe(200);
    expect((await call("GET", "/api/mfm/auth/me")).statusCode).toBe(401);
  });

  it("lets an invited teammate sign in once they set a password (the account is not left pending)", async () => {
    const team = get<TeamService>(app, TeamService);
    const email = `invitee+${Date.now()}@mfm.test`;
    const member = await as(org.ownerId, org, () => team.invite({ email, displayName: "New Editor", roleKey: "mfm_editor" }, org.ownerId));
    const status = await asSystem(() =>
      unitOfWork.transaction(() => sql<{ status: string; email_verified_at: Date | null }>`select status, email_verified_at from users where id = ${member.userId}`.execute(currentExecutor())),
    );
    expect(status.rows[0]).toMatchObject({ status: "active", email_verified_at: null });

    // Before setting a password nobody can sign in (the invite password is random and never shown).
    expect((await call("POST", "/api/mfm/auth/sign-in", { email, password: "guess-the-password" })).statusCode).toBe(401);

    // Setting the password (what the emailed reset link does) is enough to get in.
    await asSystem(() => get<IdentityService>(app, IdentityService).setPassword(member.userId, "a brand new password", org.ownerId));
    const signIn = await call("POST", "/api/mfm/auth/sign-in", { email, password: "a brand new password" });
    expect(signIn.statusCode).toBe(200);
    expect(signIn.json().permissions).toContain("read:mfm_dashboard");
  });

  it("verifies an email through MFM's endpoint and rejects bad tokens cleanly", async () => {
    const bad = await call("POST", "/api/mfm/auth/email/verify", { token: "not-a-real-token-123" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("identity.invalid_verification_token");
    expect((await call("POST", "/api/mfm/auth/email/verify", { token: "not-a-real-token-123" }, { origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await call("POST", "/api/mfm/auth/email/verify", { token: "x" })).statusCode).toBe(400);
  });
  it("manages the team: role changes, removal, last-owner protection, and who may do what", async () => {
    const team = get<TeamService>(app, TeamService);
    const editor = await seedMember(app, org, "mfm_editor");
    const managing = await seedMember(app, org, "mfm_managing_editor");

    // Only the owner role can assign roles or invite; an editor or managing editor cannot.
    await expect(as(managing, org, () => team.invite({ email: `x+${Date.now()}@mfm.test`, displayName: "X", roleKey: "mfm_owner" }, managing))).rejects.toMatchObject({ code: "mfm.team.forbidden" });

    // Promote the editor to managing editor, then back.
    expect((await as(org.ownerId, org, () => team.changeRole(editor, "mfm_managing_editor", org.ownerId))).roleKey).toBe("mfm_managing_editor");
    expect((await as(org.ownerId, org, () => team.changeRole(editor, "mfm_editor", org.ownerId))).roleKey).toBe("mfm_editor");

    // The last owner can neither be demoted nor removed, and nobody removes themselves.
    await expect(as(org.ownerId, org, () => team.changeRole(org.ownerId, "mfm_editor", org.ownerId))).rejects.toMatchObject({ code: "mfm.team.last_owner" });
    await expect(as(org.ownerId, org, () => team.remove(org.ownerId, org.ownerId))).rejects.toMatchObject({ code: "mfm.team.remove_self" });
    const second = await seedMember(app, org, "mfm_owner");
    await expect(as(second, org, () => team.remove(org.ownerId, second))).resolves.toBeUndefined();
    await expect(as(second, org, () => team.remove(second, second))).rejects.toMatchObject({ code: "mfm.team.remove_self" });
    // With a single owner again, demoting them is refused.
    await expect(as(second, org, () => team.changeRole(second, "mfm_editor", second))).rejects.toMatchObject({ code: "mfm.team.last_owner" });

    // Removing a member takes away their access.
    await as(second, org, () => team.remove(editor, second));
    expect((await as(second, org, () => team.list())).some((m) => m.userId === editor)).toBe(false);

    // Names are readable by any member, without emails.
    const people = await as(managing, org, () => team.people());
    expect(people.length).toBeGreaterThan(0);
    expect(JSON.stringify(people)).not.toContain("@");
  });
});

