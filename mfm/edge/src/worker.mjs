import "reflect-metadata";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../../backend/dist/mfm/backend/app/app.module.js";
import { PublishingScheduler } from "../../backend/dist/mfm/backend/app/mfm/publishing/scheduler.js";
import { OutboxWorker } from "../../backend/dist/core/events/outbox/outbox-worker.js";
import { runWithContext } from "../../backend/dist/core/kernel/logging/context.js";
import { EdgeHttpAdapter } from "./nest-edge-adapter.mjs";
import { setEdgeEnv } from "./edge-pool.mjs";

/**
 * Cloudflare Worker entry for the MFM Workspace: ONE origin serves the dashboard (static assets)
 * and the API (`/api/*`), so the refresh cookie stays first-party and SameSite=Strict.
 *
 *   fetch      `/api/*` → Nest (the same AppModule as Node) through EdgeHttpAdapter.
 *              Everything else is served from the assets binding before this code runs
 *              (wrangler.jsonc: assets.run_worker_first = ["/api/*"]).
 *   scheduled  every minute: publish due scheduled content, then deliver the Core outbox
 *              (password-reset / invite emails). Replaces Node's timers.
 */

// Core binds each request's context with AsyncLocalStorage.enterWith() (from its middleware).
// Workers implement run() but not enterWith(); every request here already runs inside run()
// with its own store, so entering a context means replacing that store's contents in place.
AsyncLocalStorage.prototype.enterWith = function enterWith(store) {
  const current = this.getStore();
  if (!current || typeof current !== "object") throw new Error("enterWith() is only supported inside run() on Workers");
  for (const key of Object.keys(current)) delete current[key];
  Object.assign(current, store);
};

// On Node the outbox worker polls with setInterval. A Worker isolate must not run timers across
// requests, so the poller never starts here; the Cron Trigger calls tick() instead.
OutboxWorker.prototype.onApplicationBootstrap = function onApplicationBootstrap() {};

let booting = null;

function boot(env) {
  if (!booting) {
    booting = (async () => {
      // Core reads its configuration from process.env (Wrangler vars/secrets populate it).
      // The database URL comes from the Hyperdrive binding, not from a secret.
      process.env.AURIC_DATABASE_URL = env.HYPERDRIVE.connectionString;
      const adapter = new EdgeHttpAdapter();
      const app = await NestFactory.create(AppModule, adapter, { logger: ["error", "warn"], abortOnError: false });
      app.setGlobalPrefix("api");
      await app.init();
      return { app, adapter };
    })().catch((err) => {
      booting = null; // let the next request retry instead of caching the failure
      throw err;
    });
  }
  return booting;
}

const failure = (status, code, message) =>
  new Response(JSON.stringify({ error: { code, message } }), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default {
  async fetch(request, env) {
    setEdgeEnv(env);
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS ? env.ASSETS.fetch(request) : failure(404, "request.invalid", "Not found.");
    let adapter;
    try {
      ({ adapter } = await boot(env));
    } catch (err) {
      console.error(JSON.stringify({ level: 50, msg: "worker boot failed", err: String(err?.stack ?? err) }));
      return failure(503, "internal", "The service is starting or unavailable. Try again shortly.");
    }
    const correlationId = request.headers.get("x-correlation-id")?.trim() || randomUUID();
    const response = await runWithContext({ correlationId }, () => adapter.handle(request));
    // Defence in depth for every API response.
    response.headers.set("x-content-type-options", "nosniff");
    if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
    return response;
  },

  async scheduled(_event, env, ctx) {
    setEdgeEnv(env);
    const { app } = await boot(env);
    ctx.waitUntil(
      runWithContext({ correlationId: `cron-${randomUUID()}` }, async () => {
        const published = await app.get(PublishingScheduler).runDue();
        const delivered = await app.get(OutboxWorker).tick();
        console.log(JSON.stringify({ level: 30, msg: "cron run", published, delivered }));
      }),
    );
  },
};
