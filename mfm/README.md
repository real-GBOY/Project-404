# MFM Workspace

Website CMS and editorial workspace for MFM (MFM, PR Circle, Gen Z Pulse), built on AURIC Core.

- `backend/`: Nest app on Core (own database, roles and JWT secret), like `atlas/backend`.
- `docs/architecture.md`: decisions, schema, permissions, API contract, environments.

Status: Phases 1–7 done (schema and RBAC, backend, sign-in, dashboard, public content API, Cloudflare Worker build, testing and hardening). Deploying needs your Cloudflare account: see `docs/deploy.md`. Test report: `docs/testing-and-hardening.md`.
