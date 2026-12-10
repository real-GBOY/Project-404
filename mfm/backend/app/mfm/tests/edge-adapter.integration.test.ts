import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { sql } from "kysely";
import { AppModule } from "@mfm/app.module.js";
import { AppSeedService } from "@mfm/seed.js";
import { REQUIRE_EMAIL_VERIFICATION, WORKER_AUTOSTART } from "@core/kernel/tokens.js";
import { currentExecutor, unitOfWork } from "@core/kernel/db/db.js";
import { runWithContext } from "@core/kernel/logging/context.js";
import { argon2Hasher as nodeHasher } from "@core/identity/infrastructure/password-hasher.js";
import { applyTestConfig, asSystem, get, hasTestDb, resetSchema, TEST_DATABASE_URL } from "@core/tests/helpers.js";
// @ts-expect-error: plain-JS module of the Cloudflare build (mfm/edge), no type declarations
import { EdgeHttpAdapter } from "../../../../edge/src/nest-edge-adapter.mjs";
// @ts-expect-error: plain-JS module of the Cloudflare build (mfm/edge), no type declarations
import { argon2Hasher as edgeHasher } from "../../../../edge/src/password-hasher.mjs";
import { migrateToLatest } from "../../../scripts/migrate.js";
import { seedOrg } from "./helpers.js";

/**
 * The Cloudflare Worker runs the SAME AppModule through mfm/edge's Nest HTTP adapter instead of
 * Fastify. This suite boots exactly that pairing in Node and drives it with Fetch API Requests,
 * so the edge path (routing, middleware, guards, pipes, the exception filter, cookies, raw
 * replies) is tested on every run, not only by hand in `wrangler dev`.
 */

/** The JSON bodies this suite reads. */
interface Body {
  error?: { code: string };
  accessToken?: string;
  refreshToken?: string;
  items?: unknown[];
}

interface Edge {
  handle(req: Request): Promise<Response>;
}

describe("edge password hasher (pure-JS argon2id) is interchangeable with Core's native one", () => {
  it("verifies hashes in both directions with Core's parameters", async () => {
    const fromNode = await nodeHasher.hash("correct horse battery staple");
    expect(await edgeHasher.verify(fromNode, "correct horse battery staple")).toBe(true);
    expect(await edgeHasher.verify(fromNode, "wrong")).toBe(false);
    const fromEdge: string = await edgeHasher.hash("another long password");
    expect(fromEdge).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await nodeHasher.verify(fromEdge, "another long password")).toBe(true);
    expect(edgeHasher.needsRehash(fromEdge)).toBe(false);
    expect(nodeHasher.needsRehash(fromEdge)).toBe(false);
    expect(await edgeHasher.verify("not-a-hash", "x")).toBe(false);
  }, 30_000);
});

const suite = hasTestDb ? describe : describe.skip;

suite("the MFM app through the Workers HTTP adapter", () => {
  let app: INestApplication;
  let edge: Edge;
  let email: string;
  const ORIGIN = "https://app.test";

  const send = (path: string, init: RequestInit & { json?: unknown } = {}) => {
    const headers = new Headers(init.headers);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    const req = new Request(`${ORIGIN}${path}`, { ...init, headers, ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}) });
    return runWithContext({ correlationId: `edge-test-${Math.random()}` }, () => edge.handle(req));
  };

  beforeAll(async () => {
    applyTestConfig();
    await resetSchema();
    await migrateToLatest(TEST_DATABASE_URL);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WORKER_AUTOSTART)
      .useValue(false)
      .overrideProvider(REQUIRE_EMAIL_VERIFICATION)
      .useValue(false)
      .compile();
    const adapter = new EdgeHttpAdapter();
    app = moduleRef.createNestApplication(adapter);
    app.setGlobalPrefix("api");
    await app.init();
    edge = adapter as Edge;
    await get<AppSeedService>(moduleRef, AppSeedService).seed();
    const org = await seedOrg(moduleRef, "MFM Edge");
    const row = await asSystem(() => unitOfWork.transaction(() => sql<{ email: string }>`select email from users where id = ${org.ownerId}`.execute(currentExecutor())));
    email = row.rows[0]!.email;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it("serves health with the correlation id and language headers set by Core's middleware", async () => {
    const res = await send("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-correlation-id")).toBeTruthy();
    expect(res.headers.get("content-language")).toBe("en");
    expect((await send("/api/health?locale=ar")).headers.get("x-content-direction")).toBe("rtl");
    expect((await send("/api/health", { method: "HEAD" })).status).toBe(200);
  });

  it("applies MFM's route allow-list and answers unknown routes with the standard error body", async () => {
    const core = await send("/api/auth/login", { method: "POST", json: { email, password: "x" } });
    expect(core.status).toBe(404);
    expect(((await core.json()) as Body).error?.code).toBe("request.invalid");
    expect((await send("/api/mfm/nope")).status).toBe(404);
  });

  it("signs in, sets the httpOnly cookie, refreshes with it, and guards routes", async () => {
    const signIn = await send("/api/mfm/auth/sign-in", { method: "POST", headers: { origin: ORIGIN }, json: { email, password: "correct horse battery staple" } });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^__Host-mfm_rt=[^;]+; .*HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const session = (await signIn.json()) as Body;
    expect(session.refreshToken).toBeUndefined();

    const authed = await send("/api/mfm/articles", { headers: { authorization: `Bearer ${session.accessToken}` } });
    expect(authed.status).toBe(200);
    expect(((await authed.json()) as Body).items).toEqual([]);
    expect((await send("/api/mfm/articles")).status).toBe(401);

    // Refresh needs the cookie AND the CSRF header from the right origin.
    const pair = cookie.split(";")[0]!;
    expect((await send("/api/mfm/auth/refresh", { method: "POST", headers: { origin: ORIGIN, cookie: pair }, json: {} })).status).toBe(403);
    const refreshed = await send("/api/mfm/auth/refresh", { method: "POST", headers: { origin: ORIGIN, cookie: pair, "x-auric-csrf": "1" }, json: {} });
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers.get("set-cookie")).toMatch(/^__Host-mfm_rt=/);

    // Validation errors keep Core's shape; body limits and bad JSON are clean 4xx.
    const invalid = await send("/api/mfm/articles", { method: "POST", headers: { authorization: `Bearer ${session.accessToken}` }, json: { internalTitle: "" } });
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as Body).error?.code).toBe("request.invalid_body");
    const bad = await send("/api/mfm/articles", { method: "POST", headers: { authorization: `Bearer ${session.accessToken}`, "content-type": "application/json" }, body: "{not json" });
    expect(bad.status).toBe(400);
    const huge = await send("/api/mfm/articles", { method: "POST", headers: { authorization: `Bearer ${session.accessToken}` }, json: { internalTitle: "x".repeat(1_100_000) } });
    expect(huge.status).toBe(413);

    // Sign-out clears the cookie (204, no body).
    const out = await send("/api/mfm/auth/sign-out", { method: "POST", headers: { origin: ORIGIN, cookie: pair, "x-auric-csrf": "1" }, json: {} });
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  });

  it("serves the public API with ETag revalidation and open CORS", async () => {
    const slug = (await asSystem(() => unitOfWork.transaction(() => sql<{ slug: string }>`select slug from organizations limit 1`.execute(currentExecutor())))).rows[0]!.slug;
    const first = await send(`/api/public/mfm/${slug}/articles?locale=en`);
    expect(first.status).toBe(200);
    expect(first.headers.get("access-control-allow-origin")).toBe("*");
    const etag = first.headers.get("etag")!;
    const again = await send(`/api/public/mfm/${slug}/articles?locale=en`, { headers: { "if-none-match": etag } });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    expect((await send(`/api/public/mfm/${slug}/articles?locale=fr`)).status).toBe(400);
  });
});
