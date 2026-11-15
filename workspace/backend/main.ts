import "reflect-metadata";
import { AppModule } from "@workspace/app.module.js";
import { AppSeedService } from "@workspace/seed.js";
import { APP_CODENAME, APP_NAME, APP_VERSION } from "@workspace/version.js";
import { bootstrapAuricApp } from "@core/http/bootstrap.js";
import { migrateToLatest } from "./scripts/migrate.js";

/**
 * Single-process entrypoint for the AURIC Workspace backend: a fully separate deployment (own database,
 * own port, own JWT secret), like Atlas and Mizan. The boot sequence and HTTP conventions are Core's
 * (`bootstrapAuricApp`); this file says what Workspace is, how it migrates (its own Prisma project) and
 * how it seeds.
 */
void bootstrapAuricApp({
  module: AppModule,
  identity: { name: APP_NAME, codename: APP_CODENAME, version: APP_VERSION },
  migrate: migrateToLatest,
  seed: (app) => app.get(AppSeedService).seed(),
});
