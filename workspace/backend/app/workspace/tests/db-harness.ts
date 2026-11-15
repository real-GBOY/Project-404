import { config as loadEnv } from "dotenv";
import pg from "pg";
import { migrateToLatest } from "../../../scripts/migrate.js";

/**
 * Test harness for Workspace's database-level guarantees (tenant isolation, visibility, approval gate).
 *
 * Deliberately NOT Core's `tests/helpers.ts`: that one resets a shared `auric_test` database and sets the
 * passwords of the shared `auric_app` / `auric_system` roles, which would break every other AURIC product
 * on the same PostgreSQL server. This harness uses its own `auric_workspace_test` database and Workspace's
 * own login roles (`npm run provision-roles`), whose passwords come from `.env`.
 *
 * Each check runs as `auric_workspace_app` (NOBYPASSRLS) in a transaction that sets the tenant context the
 * way Core's request pipeline does (`app.organization_id`, `app.user_id`), then rolls back.
 */
loadEnv();

const TEST_DB = "auric_workspace_test";

function envUrl(name: string): URL | null {
  const raw = process.env[name];
  return raw ? new URL(raw) : null;
}

function withDb(url: URL, db: string): string {
  const u = new URL(url.toString());
  u.pathname = `/${db}`;
  return u.toString();
}

const owner = envUrl("AURIC_DATABASE_URL");
const app = envUrl("AURIC_APP_DATABASE_URL");

/** Integration suites are skipped unless the owner and the Workspace app-role URLs are configured. */
export const hasWorkspaceTestDb = Boolean(owner && app);

export const OWNER_URL = owner ? withDb(owner, TEST_DB) : "";
export const APP_URL = app ? withDb(app, TEST_DB) : "";

/** Create (if needed) and reset the test database, then apply every migration as the schema owner. */
export async function prepareDatabase(): Promise<void> {
  const admin = new pg.Client({ connectionString: withDb(owner!, "postgres") });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [TEST_DB]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: OWNER_URL });
  await client.connect();
  try {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE");
    await client.query("CREATE SCHEMA public");
  } finally {
    await client.end();
  }
  await migrateToLatest(OWNER_URL);
}

/** A connection as the schema owner (superuser): bypasses RLS, used only to arrange test data. */
export async function withOwner<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/**
 * Run `fn` as the restricted application role inside the tenant context of `userId` in `organizationId`
 * (omit both for "no context"). Always rolls back, so each check starts from the arranged data.
 */
export async function asApp<T>(
  ctx: { organizationId?: string; userId?: string },
  fn: (c: pg.Client) => Promise<T>,
): Promise<T> {
  const c = new pg.Client({ connectionString: APP_URL });
  await c.connect();
  try {
    await c.query("BEGIN");
    if (ctx.organizationId) await c.query("SELECT set_config('app.organization_id', $1, true)", [ctx.organizationId]);
    if (ctx.userId) await c.query("SELECT set_config('app.user_id', $1, true)", [ctx.userId]);
    return await fn(c);
  } finally {
    await c.query("ROLLBACK").catch(() => undefined);
    await c.end();
  }
}

/** Run a statement that must fail; return the Postgres error (for its code and constraint name). */
export async function expectDbError(c: pg.Client, sql: string, params: unknown[] = []): Promise<pg.DatabaseError> {
  // A savepoint keeps the surrounding transaction usable after the expected failure.
  await c.query("SAVEPOINT expect_error");
  try {
    await c.query(sql, params);
  } catch (err) {
    await c.query("ROLLBACK TO SAVEPOINT expect_error");
    return err as pg.DatabaseError;
  }
  throw new Error(`expected the statement to fail, but it succeeded: ${sql}`);
}
