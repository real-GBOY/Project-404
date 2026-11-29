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
 * Database release step for a deployed MFM Workspace (preview or production). The Worker never
 * migrates or seeds at boot; an operator runs this from a machine, against the DIRECT database
 * URL (not the Hyperdrive one):
 *
 *   AURIC_DATABASE_URL=postgres://…  npm run release:db -- --confirm-host <db-host>
 *
 *   1. applies pending migrations (prisma migrate deploy);
 *   2. seeds Core + MFM permissions and roles (idempotent);
 *   3. optionally creates the FIRST workspace owner and the "MFM" organization, only when
 *      MFM_OWNER_EMAIL and MFM_OWNER_PASSWORD are set and that account does not exist yet.
 *      The operator vouches for this address, so it is marked verified.
 *
 * `--confirm-host` must equal the database host in AURIC_DATABASE_URL, so a wrong environment
 * variable cannot migrate the wrong database.
 */
async function main() {
  const url = new URL(getConfig().databaseUrl);
  const i = process.argv.indexOf("--confirm-host");
  const confirm = i > 0 ? process.argv[i + 1] : undefined;
  if (!confirm || confirm !== url.hostname) {
    console.error(`Refusing: pass --confirm-host ${url.hostname} to confirm this is the database you mean to release.`);
    process.exit(1);
  }

  console.log(`› migrating ${url.hostname}/${url.pathname.slice(1)}`);
  await migrateToLatest(url.toString());

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error", "warn"] });
  try {
    console.log("› seeding permissions and roles");
    await app.get(AppSeedService).seed();

    const email = process.env.MFM_OWNER_EMAIL?.trim().toLowerCase();
    const password = process.env.MFM_OWNER_PASSWORD;
    if (!email) {
      console.log("✓ released (no MFM_OWNER_EMAIL set, so no owner was created)");
      return;
    }
    if (!password || password.length < 12) {
      console.error("MFM_OWNER_PASSWORD must be at least 12 characters.");
      process.exit(1);
    }
    const existing = await runAsSystem(() =>
      unitOfWork.transaction(() => sql<{ id: string }>`select id from users where email = ${email}`.execute(currentExecutor())),
    );
    if (existing.rows[0]) {
      console.log("✓ released (the owner account already exists; nothing changed)");
      return;
    }
    const userId = (await app.get(IdentityService).register({ email, password, displayName: "MFM Owner" })).id;
    await runAsSystem(() =>
      unitOfWork.transaction(() => sql`update users set status = 'active', email_verified_at = coalesce(email_verified_at, now()) where id = ${userId}`.execute(currentExecutor())),
    );
    const orgId = (await app.get(OrganizationService).createOrganization({ name: "MFM", createdBy: userId })).id;
    await runAsSystem(() => app.get(RbacService).assignRole(userId, "mfm_owner", userId, orgId));
    console.log(`✓ released, and created the first owner in organization ${orgId}`);
  } finally {
    await app.close();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
