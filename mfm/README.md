# MFM Workspace

Website CMS and editorial workspace for MFM (MFM, PR Circle, Gen Z Pulse), built on AURIC Core.

- `backend/`: Nest app on Core (own database, roles and JWT secret), like `atlas/backend`.
- `docs/architecture.md`: decisions, schema, permissions, API contract, environments.

Status: Phases 1–6 built (schema and RBAC, backend, sign-in, dashboard, public content API, Cloudflare Worker build). Deploying needs your Cloudflare account: see `docs/deploy.md`.
