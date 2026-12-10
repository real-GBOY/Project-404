import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { sql } from "kysely";
import { getConfig } from "@core/kernel/config.js";
import { currentExecutor, unitOfWork } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { IdentityService } from "@core/identity/application/identity-service.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";
import { AppModule } from "@mfm/app.module.js";
import { AppSeedService } from "@mfm/seed.js";
import { migrateToLatest } from "./migrate.js";

/**
 * DEVELOPMENT ONLY: create the first MFM workspace owner on a LOCAL database, so the dashboard can
 * be signed in to. MFM has no self sign-up, and Core requires email verification, so on a dev
 * machine without email this marks the account verified directly.
 *
 *   MFM_DEV_OWNER_EMAIL=… MFM_DEV_OWNER_PASSWORD=… npm run dev:seed-owner
 *   (or put both in mfm/backend/.env, which is gitignored)
 *
 * Refuses to run unless the database host is localhost. Idempotent.
 */
async function main() {
  const url = new URL(getConfig().databaseUrl);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
    console.error(`Refusing to seed ${url.hostname}: this script only runs against a local database.`);
    process.exit(1);
  }
  const email = process.env.MFM_DEV_OWNER_EMAIL;
  const password = process.env.MFM_DEV_OWNER_PASSWORD;
  if (!email || !password || password.length < 10) {
    console.error("Set MFM_DEV_OWNER_EMAIL and MFM_DEV_OWNER_PASSWORD (10+ characters) in mfm/backend/.env.");
    process.exit(1);
  }

  await migrateToLatest();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error", "warn"] });
  await app.get(AppSeedService).seed();
  const identity = app.get(IdentityService);
  const orgs = app.get(OrganizationService);
  const rbac = app.get(RbacService);

  const existing = await runAsSystem(() =>
    unitOfWork.transaction(() => sql<{ id: string }>`select id from users where email = ${email.toLowerCase()}`.execute(currentExecutor())),
  );
  let userId = existing.rows[0]?.id;
  if (!userId) {
    userId = (await identity.register({ email, password, displayName: "MFM Owner" })).id;
    console.log("created owner account");
  }
  await runAsSystem(() =>
    unitOfWork.transaction(() => sql`update users set status = 'active', email_verified_at = coalesce(email_verified_at, now()) where id = ${userId}`.execute(currentExecutor())),
  );

  const memberships = await runAsSystem(() =>
    unitOfWork.transaction(() => sql<{ organization_id: string }>`select organization_id from organization_members where user_id = ${userId}`.execute(currentExecutor())),
  );
  let orgId = memberships.rows[0]?.organization_id;
  if (!orgId) {
    orgId = (await orgs.createOrganization({ name: "MFM", createdBy: userId })).id;
    console.log("created organization MFM");
  }
  await runAsSystem(() => rbac.assignRole(userId!, "mfm_owner", userId!, orgId!)).catch(() => undefined);
  console.log(`ready: the owner can sign in to the MFM Workspace (organization ${orgId})`);
  await app.close();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
