# Deploying the MFM Workspace to Cloudflare (Phase 6)

One Cloudflare Worker serves **both** the dashboard (static files) and the API (`/api/*`) on one
origin, so the refresh cookie stays first-party (`__Host-mfm_rt`, `SameSite=Strict`).

```
browser ──► Worker "mfm-workspace"
              ├─ /*        → static assets (mfm/web/dist), SPA fallback, security headers (_headers)
              ├─ /api/*    → NestJS (same AppModule as Node) through EdgeHttpAdapter
              └─ cron * * * * *  → publish due scheduled content, then send queued emails (outbox)
                 │
                 ├─ Hyperdrive ──► PostgreSQL (Neon or the VPS)
                 └─ R2 (S3 API) ◄── browser uploads directly with presigned URLs
```

## What is built and verified (locally, in Cloudflare's runtime)

The Worker was built and run with `wrangler dev --local` (workerd 4.169) against the local `mfm_dev`
database through a local Hyperdrive binding. Checked by hand on 29 Nov 2026:

| Check | Result |
|---|---|
| Nest boots in the Worker, `/api/health` | ✅ 200 |
| Sign-in with a password hashed on Node (pure-JS argon2id) | ✅ 200 in about 1.1 s; wrong password 401 |
| `__Host-mfm_rt` cookie set; refresh with cookie + CSRF header | ✅ |
| Authenticated routes (dashboard, articles, team), 401 without a token | ✅ |
| Validation errors in the same `{error:{code,message,details}}` shape as Node | ✅ |
| Public API, ETag → 304 | ✅ |
| Dashboard served by the Worker: sign-in session, articles, editor, pages; no console or CSP errors | ✅ (browser) |
| Cron handler: scheduler run + outbox delivery (forgot-password → email channel) | ✅ (email logged as NOT sent: no provider configured) |
| Bundle size | 2.9 MB raw / 447 KB gzipped (Paid limit 10 MB) |

**Not verified yet** (they need your Cloudflare account): real Hyperdrive pooling with
`SET LOCAL`, cold-start CPU on Cloudflare's machines, R2 uploads from the browser, a real email
provider, the custom domain. Media upload does not work under `wrangler dev --local`, because the
local-disk storage driver has no real disk inside workerd; preview and production use R2.

## How the Worker build works (no Core files are changed)

`mfm/edge/build.mjs`:

1. compiles the backend with `tsc`, exactly as for Node (Nest's DI needs decorator metadata, which
   esbuild cannot emit);
2. builds the dashboard with Vite;
3. copies the compiled backend to `mfm/edge/.build/` and swaps four Node-only Core modules **in
   that copy only**:

| Core module | Worker replacement | Why |
|---|---|---|
| `kernel/db/pool` | `edge-pool.mjs`: one short-lived client per checkout | Workers cannot share sockets across requests; Hyperdrive does the pooling |
| `identity/infrastructure/password-hasher` | `password-hasher.mjs`: pure-JS argon2id, same parameters | native argon2 and runtime WASM are not allowed |
| `notifications/infrastructure/email-channel` | `email-channel.mjs`: HTTP email API (Resend) | SMTP needs raw sockets |
| `kernel/db/migrate` | `edge-migrate.mjs`: refuses | migrations run from a machine (`release:db`), never at boot |

4. Wrangler bundles `.build/edge/worker.mjs`. The packages MFM never uses on the edge
   (`@nestjs/swagger`, `socket.io`, `dotenv`, Nest's optional add-ons) are aliased to stubs in
   `wrangler.jsonc`.

`src/nest-edge-adapter.mjs` is a NestJS HTTP adapter (like `@nestjs/platform-fastify`), so Nest's own
router still applies the same guards, Zod pipes, middleware and exception filter to the same
controllers. `src/worker.mjs` adds two small runtime shims: `AsyncLocalStorage.enterWith` (Workers
only implement `run`), and the outbox poller does not start a timer (the cron calls `tick()`).

## Run it locally in the Workers runtime

```bash
cd mfm/edge
npm install                       # wrangler, esbuild, @noble/hashes (build tooling)
npm run build
# .dev.vars (gitignored) needs AURIC_JWT_SECRET=<random>
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://…/mfm_dev npx wrangler dev --local
# → http://localhost:8787   (the cron: curl "http://localhost:8787/cdn-cgi/handler/scheduled")
```

## What you need to do first (accounts and decisions)

I cannot create accounts, enter payment details or log in to Cloudflare for you. These are yours:

1. **Cloudflare**: an account on **Workers Paid** (about $5/month; check the current price). Then
   on this machine: `npx wrangler login` (from `mfm/edge`).
2. **Database for preview**: a Neon project (or say "use the VPS"). Paste connection strings only
   into Wrangler/Hyperdrive commands and your terminal, never into chat or files in git.
3. **Production database decision** (from the infrastructure report): (b) Neon paid or (c) upgrade
   the VPS Postgres. I recommend not using the Postgres 12 VPS as it is.
4. **Email** (invites and password resets): a Resend account and a verified sender domain, or tell
   me another provider and I will add an adapter. Without one, emails are logged and not sent.
5. **Hostnames**: for example `workspace.mfmpr.com` for the Worker, on a zone in your Cloudflare account.

## Preview deployment: step by step (run by you, or by me once you approve each step)

```bash
cd mfm/edge

# 1. R2 bucket for media, plus an R2 API token (Dashboard → R2 → Manage API tokens, Object Read & Write
#    on this bucket only). Allow direct browser uploads from the preview URL:
npx wrangler r2 bucket create mfm-media-preview
npx wrangler r2 bucket cors set mfm-media-preview --file r2-cors.preview.json   # see below

# 2. Database: create the login roles the app uses (in the Neon SQL editor or psql):
#      CREATE ROLE mfm_app LOGIN PASSWORD '…' IN ROLE auric_app;
#      CREATE ROLE mfm_system LOGIN PASSWORD '…' IN ROLE auric_system;
#    (auric_app / auric_system are created by the first migration, step 4. Run step 4 first, then this.)

# 3. Hyperdrive configs (one per role), then put their ids into wrangler.jsonc → env.preview:
npx wrangler hyperdrive create mfm-preview-app    --connection-string="postgres://mfm_app:…@<host>/<db>?sslmode=require"
npx wrangler hyperdrive create mfm-preview-system --connection-string="postgres://mfm_system:…@<host>/<db>?sslmode=require"
#    add { "binding": "HYPERDRIVE_SYSTEM", "id": "…" } next to HYPERDRIVE in env.preview

# 4. Migrate + seed + first owner, from mfm/backend, with the DIRECT owner connection string:
cd ../backend
AURIC_DATABASE_URL="postgres://<owner>:…@<host>/<db>?sslmode=require" \
MFM_OWNER_EMAIL="…" MFM_OWNER_PASSWORD="…" \
npm run release:db -- --confirm-host <host>
cd ../edge

# 5. Secrets (each command prompts for the value; nothing is stored in git):
npx wrangler secret put AURIC_JWT_SECRET --env preview          # a new random value, unique to MFM
npx wrangler secret put AURIC_R2_ACCOUNT_ID --env preview
npx wrangler secret put AURIC_R2_ACCESS_KEY_ID --env preview
npx wrangler secret put AURIC_R2_SECRET_ACCESS_KEY --env preview
npx wrangler secret put AURIC_EMAIL_PROVIDER --env preview      # resend
npx wrangler secret put AURIC_EMAIL_API_KEY --env preview

# 6. Replace the REPLACE_ values in wrangler.jsonc → env.preview (URL, sender), then deploy:
npm run deploy:preview
```

`r2-cors.preview.json` (replace the origin with the preview URL):

```json
{ "rules": [{ "allowed": { "origins": ["https://mfm-workspace-preview.<account>.workers.dev"], "methods": ["PUT", "GET"], "headers": ["content-type"] }, "maxAgeSeconds": 3600 }] }
```

### Smoke test after a deploy

- [ ] `GET /api/health` → 200
- [ ] the dashboard loads; sign in as the owner; reload the page → still signed in
- [ ] create an article, submit, approve, publish → `GET /api/public/mfm/mfm/articles` shows it
- [ ] upload an image in Media; it shows in the library
- [ ] invite a teammate → the email arrives (check the provider's log)
- [ ] schedule an article two minutes ahead → it goes live by itself
- [ ] `wrangler tail --env preview` shows no errors

## Production

Same steps with `--env production` and the production bucket, database and hostname. It is
**never** part of an ordinary deploy: `npm run release:prod` is run only after you approve that
release, and production migrations (`release:db`) are run only after a database backup.

Recommended in the Cloudflare dashboard: a WAF rate-limiting rule on `/api/mfm/auth/*` and
`/api/public/*` (in addition to the application's own Postgres-backed limits).

## Open questions to settle on the real account

- Neon may not let a non-superuser create a `BYPASSRLS` role, which the first migration does for
  `auric_system`. If that migration fails on Neon, we need a different approach for the system role.
  I have not tested this.
- `SET LOCAL` through real Hyperdrive pooling. Transaction-scoped settings should be safe, but it
  must be checked once on the real config, with two tenants.
- Cold start and login CPU on Cloudflare's machines (local: about 1.1 s for a login).
