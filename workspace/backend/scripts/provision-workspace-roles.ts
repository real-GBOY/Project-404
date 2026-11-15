import pg from "pg";
import { getConfig } from "@core/kernel/config.js";

/**
 * Dedicated runtime logins for AURIC Workspace (idempotent).
 *
 * Why not Core's provision-db approach: `auric_app` / `auric_system` are cluster-wide roles shared by every
 * AURIC product on the same PostgreSQL server (Atlas, Raqib, Admit, …). Setting their passwords here would
 * break the other products' logins. Instead Workspace gets its own login roles that *inherit* the shared ones:
 *
 *   auric_workspace_app     LOGIN NOBYPASSRLS, member of auric_app     → grants + RLS exactly as auric_app
 *   auric_workspace_system  LOGIN BYPASSRLS,   member of auric_system  → BYPASSRLS is not inherited, so set here
 *
 * The RLS policies in the security migrations have no `TO` clause, so they apply to these roles too.
 *
 *   AURIC_DATABASE_URL                 superuser / CREATEROLE connection (owner)
 *   AURIC_WORKSPACE_APP_DB_PASSWORD    password for auric_workspace_app
 *   AURIC_WORKSPACE_SYSTEM_DB_PASSWORD password for auric_workspace_system
 *
 *   npm run provision-roles
 */
async function main() {
  const { databaseUrl } = getConfig();
  const appPw = requireEnv("AURIC_WORKSPACE_APP_DB_PASSWORD");
  const systemPw = requireEnv("AURIC_WORKSPACE_SYSTEM_DB_PASSWORD");

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    for (const [role, parent, pw, bypass] of [
      ["auric_workspace_app", "auric_app", appPw, false],
      ["auric_workspace_system", "auric_system", systemPw, true],
    ] as const) {
      await client.query(
        `DO $$ BEGIN
           IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
             CREATE ROLE "${role}" LOGIN INHERIT;
           END IF;
         END $$;`,
      );
      // Utility statements take no bind parameters, so the password is escaped and inlined.
      await client.query(
        `ALTER ROLE "${role}" LOGIN INHERIT PASSWORD ${client.escapeLiteral(pw)} ${bypass ? "BYPASSRLS" : "NOBYPASSRLS"}`,
      );
      await client.query(`GRANT "${parent}" TO "${role}"`);
    }
    console.log("✓ auric_workspace_app / auric_workspace_system provisioned");
  } finally {
    await client.end();
  }
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} must be set`);
  return v;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
