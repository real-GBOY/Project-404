import "reflect-metadata";
import { AppModule } from "@mfm/app.module.js";
import { AppSeedService } from "@mfm/seed.js";
import { APP_CODENAME, APP_NAME, APP_VERSION } from "@mfm/version.js";
import { bootstrapAuricApp } from "@core/http/bootstrap.js";
import { migrateToLatest } from "./scripts/migrate.js";

/**
 * Node entrypoint for the MFM Workspace backend: a separate deployment from Mizan, Atlas and the
 * others (own database, own port, own JWT secret). Used for local development and tests.
 * The Cloudflare Workers entry (edge HTTP adapter over the same use cases) arrives in Phase 6;
 * see mfm/docs/architecture.md, ADR-002.
 */
void bootstrapAuricApp({
  module: AppModule,
  identity: { name: APP_NAME, codename: APP_CODENAME, version: APP_VERSION },
  migrate: migrateToLatest,
  seed: (app) => app.get(AppSeedService).seed(),
});
