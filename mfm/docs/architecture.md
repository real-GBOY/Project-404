# MFM Workspace: architecture (Phase 1)

MFM Workspace is the website CMS and editorial workspace for MFM, built on AURIC Core the same way as Atlas, Mizan and Workspace: its own app, database, users, roles and JWT secret, importing Core's source.

**Status:** Phases 1 to 3 done (architecture, core backend, authentication). Articles, pages, taxonomy, media, dashboard, activity, settings and the scheduler are implemented behind Core auth and RBAC, with 44 passing tests (unit and integration on Postgres). Still to come: the dashboard web app (Phase 4), the public API (Phase 5) and the Cloudflare entry (Phase 6).

## Decisions

### ADR-001: MFM is an AURIC product, not a module mounted in another product
Every Core-based product here is a separate deployment that shares Core by import (`docs/backend-deployment-overview.md`). MFM follows that: `mfm/backend` (Nest composition root `app/app.module.ts`) plus, in Phase 4, `mfm/web`.
- **Gets from Core:** identity, organizations, RBAC, audit, files, notifications, events and the kernel.
- **Never touches** another product's tables or code.

### ADR-002: On Cloudflare Workers, an edge HTTP adapter replaces Fastify
Tested in the Workers runtime (see the infrastructure decision report):
- Fastify can't run there, because Workers forbid runtime code generation.
- Nest's DI container, `pg` + Kysely, `jsonwebtoken`, `node:crypto` and `process.env` all work.

So production on Workers uses a small router that calls the same use cases from the Nest DI container. Node + Fastify stays for local development and tests. Business logic is written once.

### ADR-003: Public content is served from frozen snapshots
- Editors always work on live rows.
- Publishing writes a revision snapshot and points `published_revision_id` at it, and the public API reads only that snapshot.
- Edits to published content, rejected drafts and anything unpublished can never leak. Re-publishing is the only way new text goes live.
- `mfm_articles_published_check` / `mfm_pages_published_check` make "published without a snapshot" impossible in the database itself.

### ADR-004: The workflow is a domain state machine, with "working copy" separate from "live"
Core deferred its workflow engine, so MFM owns one: `app/mfm/articles/domain/workflow.ts`. Two facts describe an article:
- **`status`** is the state of the working copy editors see.
- **Live** means a published snapshot is being served (`published_revision_id`).

How they interact:
- **Edits after approval:** editing an approved or published article sends the working copy back to draft for review again. A live snapshot stays public until the new version is published.
- **Unpublish** removes the live snapshot. **Archive** also takes the article off the site.
- **Gating:** every action needs a specific permission and an allowed source state. Use cases persist only what `planTransition()` returns, so no endpoint takes a raw status.
- **Idempotent publishing:** publishing what is already live and unchanged is a no-op.
- **Scheduling:** the scheduler claims rows with `FOR UPDATE` and re-checks them, so overlapping runs publish once.
- **History:** every status change goes to `mfm_article_transitions` and every action to the Core audit log, in the same transaction as the change.

### ADR-005: A controlled page builder with typed sections
- **Section types:** 13 of them (`app/mfm/pages/domain/sections.ts`), each with a Zod schema for `config` (language-neutral) and per-locale content.
- **No free-form HTML or script:** text is plain or the editor's structured JSON, links must be `https://`, `mailto:`, `tel:` or a site path (never `javascript:`, `data:` or protocol-relative), and images are media-library ids.
- **Drafts vs publishing:** drafts may be half-translated, but publishing requires every published locale.

### ADR-006: Bilingual by column, not by row
- Localized text lives in `*_locales` rows keyed by (`locale` ∈ `en`/`ar`).
- Slugs are unique per organization and locale, and Arabic slugs keep Arabic letters.
- `hasArabic()` lets validation stop Arabic text landing in English fields and vice versa.

### ADR-007: Media bytes in R2, metadata in Postgres
- `mfm_media` wraps a Core `files` row.
- Uploads use Core's presigned direct-to-R2 flow, so R2 keys never reach the browser.
- **Allow-list:** JPEG, PNG, WebP and PDF only. SVG is refused until a sanitizer exists.
- **Tenant agreement:** a trigger enforces it with the Core file (Core's `files` has no composite key, and Core tables are not altered).
- **Safe deletion:** `mfm_media_usages` blocks deleting media that is still in use.

### ADR-008: Tenancy is enforced by the database
- **RLS:** every MFM table has `organization_id`, a FORCEd `tenant_isolation` policy (same text as Atlas), and composite `(organization_id, id)` foreign keys.
- **Organization id comes from the token:** taken from the authenticated request context (the JWT `org` claim), never from request bodies.
- **Cross-tenant work:** only the scheduler runs across tenants, as `auric_system`.

## Domain boundaries

| Area | Tables | Notes |
|---|---|---|
| Articles | `mfm_articles`, `mfm_article_locales`, `mfm_article_tags`, `mfm_article_revisions`, `mfm_article_transitions` | workflow, revisions, SEO per locale |
| Pages | `mfm_pages`, `mfm_page_locales`, `mfm_page_sections`, `mfm_page_revisions` | section composition, publish snapshots |
| Taxonomy | `mfm_categories`, `mfm_category_locales`, `mfm_tags`, `mfm_tag_locales` | localized names, slugs and SEO |
| Media | `mfm_media`, `mfm_media_usages` (+ Core `files`) | R2 bytes, alt text and captions in both languages |
| Settings | `mfm_settings` | default locale, site URL |
| From Core | users, organizations, members, roles, permissions, audit_logs, files, notifications, outbox | reused, not duplicated |

## Permissions and roles

Format `action:resource`. Seeded by `app/seed.ts` from `app/mfm/permissions.ts` and `app/mfm/shared/roles.ts`.

| Permission | Owner | Managing Editor | Editor | Author | Reviewer | Viewer |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `read:mfm_dashboard`, `read:mfm_article`, `read:mfm_page`, `read:mfm_media` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `create:mfm_article`, `update:mfm_article` (own), `submit:mfm_article` | ✓ | ✓ | ✓ | ✓ | | |
| `update_any:mfm_article` | ✓ | ✓ | ✓ | | | |
| `review:mfm_article` | ✓ | ✓ | | | ✓ | |
| `schedule:mfm_article`, `publish:mfm_article`, `delete:mfm_article` | ✓ | ✓ | | | | |
| `create:mfm_page`, `publish:mfm_page` | ✓ | ✓ | | | | |
| `update:mfm_page`, `manage:mfm_taxonomy`, `manage:mfm_seo`, `update:mfm_media` | ✓ | ✓ | ✓ | | | |
| `upload:mfm_media` | ✓ | ✓ | ✓ | ✓ | | |
| `delete:mfm_media` | ✓ | ✓ | | | | |
| `read:mfm_analytics` | ✓ | ✓ | | | ✓ | ✓ |
| `manage:mfm_settings` + Core team, role and audit permissions | ✓ | (audit read) | | | | |

## API contract (management routes built in Phase 2; public routes in Phase 5)

All management routes are under `/api/mfm/*`, behind Core's `JwtAuthGuard` + `PermissionGuard`. Public routes are under `/api/public/mfm/*`: read-only, snapshot-backed and cacheable.

| Route | Permission |
|---|---|
| `GET /api/mfm/dashboard` | `read:mfm_dashboard` |
| `GET/POST /api/mfm/articles`, `GET/PATCH/DELETE /api/mfm/articles/:id` | read / create / update (own or any) / delete |
| `POST /api/mfm/articles/:id/{submit,approve,request-changes,schedule,unschedule,publish,unpublish,archive,restore}` | per workflow rule |
| `GET /api/mfm/articles/:id/revisions`, `POST …/revisions/:n/restore` | read / update |
| `GET/POST /api/mfm/pages`, `PATCH /api/mfm/pages/:id`, `PUT /api/mfm/pages/:id/sections`, `POST …/{publish,schedule,unpublish}` | read / create / update / publish |
| `GET/POST/PATCH/DELETE /api/mfm/categories`, `…/tags` | `manage:mfm_taxonomy` (reads: `read:mfm_article`) |
| `GET /api/mfm/media`, `POST /api/mfm/media/uploads` (presign), `POST …/:id/confirm`, `PATCH/DELETE /api/mfm/media/:id` | read / upload / update / delete |
| `GET /api/mfm/activity` | `read:mfm_analytics` (Core audit, MFM resources) |
| `GET /api/public/mfm/:site/…` (see below) | public: published snapshots only, no editorial fields |

**Core's own HTTP routes are not exposed** (`/api/auth`, `/api/organizations`, `/api/rbac`, …). An allow-list (`shared/route-gate.middleware.ts`, as middleware and a global guard) leaves only `/api/mfm/*`, `/api/public/mfm/*`, `/api/health` and the local upload target. MFM's own routes use Core's services. On Workers, MFM's edge adapter moves the refresh token into an `__Host-` httpOnly cookie (infrastructure report §5).

## Sign-in and session (Phase 3)

The dashboard signs in through MFM's own session routes on top of Core Identity. There is no second identity system.

| Route | What it does |
|---|---|
| `POST /api/mfm/auth/sign-in` | Rate limited by IP and email before any password check. Core verifies the credentials, and MFM requires `read:mfm_dashboard` in the chosen organization. Several organizations return `chooseOrganization`. The refresh token goes into the `__Host-mfm_rt` cookie (HttpOnly, Secure, SameSite=Strict, Path=/, no Domain), the access token into the body. |
| `POST /api/mfm/auth/refresh` | Needs the cookie, `X-AURIC-CSRF: 1` and an allowed Origin. It rotates the cookie. Core revokes every session if an old cookie is replayed. Optional `organizationId` switches organization. |
| `POST /api/mfm/auth/sign-out` | Same CSRF rules. Revokes the session and clears the cookie. |
| `POST /api/mfm/auth/password/forgot`, `…/reset` | Rate limited. Forgot always answers 204, so accounts can't be discovered. |
| `GET /api/mfm/auth/me` | The current user's organization and permissions, for permission-aware navigation. |

- **Rate limits** (`app/mfm/auth/rate-limiter.ts`): a fixed window in `mfm_rate_limits`, shared by every process or isolate, keyed by SHA-256 hashes. That table is readable only by the system role.
- **Rules:** login 8 per 15 minutes per email and 30 per IP, forgot 3 per hour per email, reset 10 per 15 minutes per IP, uploads 60 per hour per user.
- **Swappable store:** a Cloudflare Rate Limiting binding or Durable Object can replace the store through `RATE_LIMIT_STORE`.
- **Invite-only:** `AURIC_SELF_SIGNUP=false` turns off Core's self-service registration.
- **Known gap (Node only):** Core's own `/api/auth/*` routes stay mounted and unthrottled. On Cloudflare only MFM routes are exposed (Phase 6). Behind nginx, block them or add an edge rule.

## Public content API (Phase 5)

The website reads `GET /api/public/mfm/:site/…`, where `:site` is the organization's slug. It is anonymous and read-only. Every route reads **published snapshots** (`mfm_*_revisions` through `published_revision_id`), never the working copy. A draft, an unpublished edit to a live article, a hidden section or an unpublished page cannot reach it. Tests in `public-api/tests/public.integration.test.ts` check each of these cases.

| Route | Returns |
|---|---|
| `GET /` | site: default locale, locales, site URL |
| `GET /articles?locale=&category=&tag=&featured=&page=&pageSize=` | live article summaries, newest first (category/tag by slug; `pageSize` ≤ 50) |
| `GET /articles/:slug?locale=` | one article: body (rich-text JSON), author display name, category, tags, featured image, SEO block, `alternates`, `media` map for body images |
| `GET /pages?locale=` | live pages (key, slug, title) for navigation |
| `GET /pages/:keyOrSlug?locale=` | one page: visible sections in order (`{type, variant, config, content}`), SEO, `media` map, `articles` map for case-study sections |
| `GET /categories?locale=`, `GET /tags?locale=` | terms in that locale with live article counts |
| `GET /sitemap` | every indexable page and article in every locale with `alternates` (noindex left out); paths only, the website owns URLs |
| `GET /media/:id` | the file: a 302 to R2 (or the bytes with the local driver). **Only media that live content or a category uses**; draft-only uploads are a 404 |

- **Localization.** `locale` is `en` or `ar`; without it, the site's default. Content not published in a locale is a 404 in that locale. `alternates` gives the slug in each other locale, for hreflang and the language switcher. Core sets `Content-Language` and `X-Content-Direction` (rtl for Arabic).
- **What is never returned:** internal titles, workflow status, revision history, editor or author ids, emails.
- **Caching.** Each JSON response has a strong ETag (If-None-Match → 304) and `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=86400, stale-if-error=86400`. With Cloudflare in front, a publish shows up within about 5 minutes and an API outage keeps serving the last copy for a day. Errors are cached for 30 s. Media redirects are cached for 60 s because they point at signed URLs.
- **CORS** is `*` without credentials on these routes only. No cookies are read or set. The dashboard's credentialed CORS is unchanged.
- **Tenancy.** The site slug is resolved to an organization with one system-context lookup (id by slug), because `organizations` is visible only to members under RLS. Everything after it runs inside that tenant, under RLS. The lookup is cached in memory for 60 s.
- **Abuse.** 600 requests per minute per IP (Postgres limiter, `public:ip`). The CDN cache absorbs normal traffic.
- **Media URLs** in responses use `MFM_PUBLIC_API_URL` when set (production), otherwise the request's own origin.

- **Search:** `GET /search?q=&locale=` searches live articles (title, excerpt, body text).
- **Moved slugs:** a slug that changed answers **301** to the current one (with `{movedTo}` in the body).

## Environments

| | Local | Preview | Production |
|---|---|---|---|
| DB | local Postgres `mfm_dev` (tests: `mfm_test`) | Neon branch via Hyperdrive | pending your decision |
| Migrations | `npm run migrate` | deploy script, preview DB only | manual release step only |
| Secrets | `mfm/backend/.env` (gitignored) | `wrangler secret --env preview` | `wrangler secret --env production` |

## Running it

```bash
cd mfm/backend
npm run migrate          # needs AURIC_DATABASE_URL in mfm/backend/.env (an MFM-only database)
npm run dev              # Node + Fastify, port from AURIC_PORT; OpenAPI at /api/docs
MFM_SCHEDULER_INTERVAL_MS=60000 npm run dev   # also publish scheduled content every minute (Node only)
AURIC_TEST_DATABASE_URL=postgres://…/mfm_test npm test   # the schema in that DB is dropped and rebuilt
```

## Cloudflare (Phase 6)

Built: `mfm/edge/`, a NestJS HTTP adapter for Workers plus a build that swaps four Node-only Core modules in a staging copy. Core's source is not edited. One Worker serves the dashboard and `/api/*`, and a cron publishes scheduled content and delivers the outbox. It was verified in `wrangler dev --local` (workerd) against the local database. See **`docs/deploy.md`** for the build, what was checked, the account steps, and the open questions:

- real Hyperdrive pooling with `SET LOCAL`
- a `BYPASSRLS` role on Neon
- cold-start CPU on Cloudflare's machines

## Testing and hardening (Phase 7)

See **`docs/testing-and-hardening.md`**: 68 tests, the dashboard flows checked in a browser, nine bugs found and fixed, the security review, and the open items.
