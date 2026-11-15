# AURIC Workspace

The central operating environment for AURIC's clients, projects, teams and deliverables. One product, two
experiences on one backend:

- **Client portal**: each client company signs in to its own private workspace (projects, progress, timeline,
  team, requests, deliverable approvals, conversations, notifications).
- **Internal AURIC portal**: the AURIC team manages every client, project, task, request, deliverable,
  client-facing update and private internal note.

Built on **AURIC Core** the same way as Atlas and Mizan: a separate deployment (own process, port, database,
users and JWT secret) that imports Core from `../../core` and adds its own `workspace` domain module.

```
workspace/
  backend/   NestJS (Fastify) on AURIC Core · app/workspace = the Workspace domain · own Prisma project
  web/       React + Vite client (AURIC design system)
```

## Tenancy

- AURIC has its own organization; every client company has its own organization (Core's tenant).
- Client users belong only to their own organization, so PostgreSQL row-level security keeps every client's
  rows invisible to every other client.
- AURIC staff have central internal identities and are explicitly added to the client organizations they
  work on, with staff roles kept separate from client roles.

## Run locally

```bash
# once, from the repo root: npm install   (backend packages come from the root, like atlas/backend)
cd workspace/backend
cp .env.example .env            # point AURIC_DATABASE_URL at a NEW empty database
npm run migrate                 # Core baseline + security migrations (+ Workspace's own)
npm run provision-roles         # dedicated RLS logins; then set AURIC_APP_/AURIC_SYSTEM_DATABASE_URL
npm run dev                     # http://localhost:3100/api/health · docs at /api/docs

cd ../web
npm install
npm run dev                     # http://localhost:5180
```

`provision-roles` creates `auric_workspace_app` / `auric_workspace_system`, which inherit the shared
`auric_app` / `auric_system` roles. It never changes those shared roles' passwords, so the other AURIC products
on the same PostgreSQL server keep working.

## Status

Phase 1 (foundation): backend on Core running with RLS enforced; the web client is still the original
prototype with demo data. The Workspace domain, sign-in and the internal portal follow in later phases.
