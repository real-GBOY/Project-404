# Phase 7: testing and hardening

Date: 29 Nov 2026. Branch `feat/mfm-workspace`. Nothing deployed.

## Test suite

`cd mfm/backend && AURIC_TEST_DATABASE_URL=postgres://…/mfm_test npm test` runs **68 tests in 10 files, all passing** (last run 29 Nov 2026).

| File | What it proves |
|---|---|
| `articles/tests/workflow.test.ts` | the editorial state machine (who may do which transition) |
| `articles/tests/articles.integration.test.ts` | draft → review → approve → schedule → publish, permissions per role |
| `pages/tests/sections.test.ts` | the 13 section schemas, slugs, Arabic detection |
| `shared/links.test.ts` | link safety in rich text and sections; the `__proto__` attribute case |
| `tests/content.integration.test.ts` | pages, taxonomy, media usage tracking, local media URLs |
| `tests/tenancy.integration.test.ts` | one organization never sees another's data (RLS) |
| `auth/tests/session.integration.test.ts` | sign-in, httpOnly cookie, CSRF, rotation, rate limits |
| `public-api/tests/public.integration.test.ts` | drafts never public, search, old-slug 301s, sitemap, caching, tenant isolation |
| `tests/hardening.integration.test.ts` | Core routes closed (middleware + guard), invite → sign-in, email verification, team management |
| `tests/edge-adapter.integration.test.ts` | the **Cloudflare adapter** running the real app, plus password hashes interchangeable between Node and the edge |

The Worker itself was also rebuilt and smoke-tested in `wrangler dev --local` (see `deploy.md`).

## Clicked through in the dashboard (browser, 1440 px)

- **Page builder:** created "About MFM", added a hero, filled it in English and Arabic, saved, published, and it is served by the public API in both languages.
- **Arabic editing:** page and article editors switch to right-to-left with `lang="ar"`; English fields stay left-to-right.
- **Media:** uploaded through the same API sequence the uploader uses; the thumbnail shows in the library.
- **Team:** invited a teammate (201, listed as active with the chosen role), then removed them.
- **Sign-in panel:** the MFM line now behaves as on the website hero (it grows out of the end arms).

## Bugs found and fixed in this phase

| # | Problem | Effect before the fix | Fix |
|---|---|---|---|
| 1 | Live permission checks ran outside a transaction, where RLS sees no role rows | invite, change role and remove member always answered "forbidden" | `AccessService` reads inside `readInTenant` |
| 2 | Team audit entries were written outside a transaction | the same team actions failed at the end with an RLS error | wrapped in a tenant transaction |
| 3 | Invitees stayed "pending" (Core requires a verified email); the verification link pointed at a page that did not exist | an invited teammate could never sign in | invitee activated at invite (they still need the emailed set-password link); new `/verify-email` page + `POST /api/mfm/auth/email/verify` |
| 4 | Core's own routes (`/api/auth`, `/api/organizations`, `/api/rbac`, …) were reachable on MFM | sign-in bypassing MFM's limits, the cookie and the workspace check; member removal bypassing last-owner protection | route **allow-list** as middleware **and** a global guard (survives the Fastify absolute-form middleware bypass advisory) |
| 5 | The uploader sent Core's local upload target without the `/api` prefix | every upload failed in local development | prefix added in `putBytes` |
| 6 | Core's local storage driver returns `/api/files/content/…`, a route Core does not have | no thumbnails in local development | MFM serves local files at `/api/mfm/media/:id/content` (same permission) |
| 7 | Bylines used the owner-only team list | editors and authors saw every name as "Teammate" | `GET /api/mfm/team/people` (names only, no emails) for every member |
| 8 | Sign-in honoured any `?next=` | could send a user to another site after signing in | only same-app paths |
| 9 | Link checks accepted `/\host` (browsers treat it as `//host`) | an editor could create an off-site link that looks like a site path | refused in rich text and sections |

Also added: public **search** (`/search?q=`, title, excerpt and body text, literal `%`/`_`) and **old-slug redirects** (301 to the current slug after a re-publish).

## Security review: what was checked

- **Authentication:** argon2id, generic errors, rate limits before hashing (sign-in, refresh, forgot, reset, verify, upload, public reads), refresh token only in a `__Host-` httpOnly SameSite=Strict cookie, rotation with reuse detection (Core), CSRF header plus origin check.
- **Authorization:** every MFM route has a permission; workflow and team rules are re-checked live in the use cases; tenant isolation by RLS (tests).
- **Input:** Zod on every body and query; rich text is an allow-list of nodes, marks and attributes; links are http(s), mailto, tel or same-site paths; uploads only jpeg/png/webp/pdf with size caps.
- **Output:** public API returns published snapshots only, no internal fields; served files carry `nosniff` and a sandbox CSP; dashboard assets carry CSP, frame-ancestors none, HSTS, noindex.
- **Secrets:** `.env` and `.dev.vars` are gitignored and not tracked; nothing secret in `wrangler.jsonc`.

## Open items (not fixed here, and why)

1. **Repo-root dependency advisories** (shared by Core, Mizan, Atlas and MFM). `npm audit --omit=dev` at the root reports 12 high and 5 moderate. Upgrading changes the shared lockfile for every product, so it needs your approval.
   - Relevant to MFM on Node: `@nestjs/platform-fastify` (middleware bypass), already mitigated for MFM by the guard. Also `nodemailer` and `zod`.
   - Not in the Worker bundle: `fastify` (Workers use the edge adapter), and the Prisma CLI, glob and mysql2, which are build/dev tools.
2. **TipTap 2 advisory** (moderate, `__proto__` in attributes). The server-side allow-list rejects it (tested). The fix is TipTap 3, a major upgrade.
3. **Core:** its local storage driver points at a route that doesn't exist (worked around in MFM). It should be fixed in Core itself, which I didn't modify.
4. **Things that need your Cloudflare and Neon accounts** (see `deploy.md`):
   - real Hyperdrive with `SET LOCAL`
   - a BYPASSRLS role on Neon
   - R2 browser uploads
   - a real email provider
5. **MFM-PR website wiring:** the API is ready. Connecting the site needs a deployed API URL and real content in the CMS, so that the live site never loses content.
