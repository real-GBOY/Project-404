# MFM Workspace: architecture (Phase 1)

MFM Workspace is the website CMS and editorial workspace for MFM, built on AURIC Core the same way as Atlas, Mizan and Workspace: its own app, database, users, roles and JWT secret, importing Core's source.

**Status:** Phase 1, architecture and database. Schema, permissions, roles, workflow rules and section schemas exist and are tested. Use cases, controllers, the dashboard and the Cloudflare entry come in later phases.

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

### ADR-004: The workflow is a domain state machine
Core deferred its workflow engine, so MFM owns one: `app/mfm/articles/domain/workflow.ts`.
- **Gating:** every action needs a specific permission and an allowed source status.
- **Interface:** use cases persist only what `planTransition()` returns, so no endpoint takes a raw status.
- **Publishing is idempotent:** publishing a published article is a no-op.
- **History:** every transition is written to `mfm_article_transitions` and the Core audit log in one transaction.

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

## API contract (Phase 2 and 5 build these)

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
| `GET /api/public/mfm/pages/:locale/:slug`, `GET /api/public/mfm/articles?locale=&category=&tag=&page=`, `GET /api/public/mfm/articles/:locale/:slug`, `GET /api/public/mfm/{categories,tags,search}` | public: published snapshots only, no editorial fields |

Team, members and roles reuse Core's `/api/organizations/*` and `/api/rbac/*`. Auth reuses Core's `/api/auth/*`. On Workers, MFM's edge adapter moves the refresh token into an `__Host-` httpOnly cookie (infrastructure report §5).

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
npm run dev              # Node + Fastify, port from AURIC_PORT
AURIC_TEST_DATABASE_URL=postgres://…/mfm_test npm test   # the schema in that DB is dropped and rebuilt
```

## Not yet verified

- `SET LOCAL` through **real** Hyperdrive pooling (local Hyperdrive is a direct connection).
- A full Core boot inside a Worker, with its CPU per request.
- Cron Triggers, Queues and Rate Limiting bindings.
- The WASM argon2 option.

All of these are planned as the Phase 1.5 spike on a real Cloudflare account.
