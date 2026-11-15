import { config as loadEnv } from "dotenv";

/**
 * Imported FIRST by the harness (ES imports evaluate in order). Core's config is parsed from the
 * environment the first time anything imports it, so the three database URLs must already point at the
 * throwaway test database by then. A booted test application can therefore never touch the development
 * database.
 */
loadEnv();

export const TEST_DB = "auric_workspace_test";

export function withDb(url: URL, db: string): string {
  const u = new URL(url.toString());
  u.pathname = `/${db}`;
  return u.toString();
}

export const ORIGINAL = {
  owner: process.env.AURIC_DATABASE_URL,
  app: process.env.AURIC_APP_DATABASE_URL,
};

for (const name of ["AURIC_DATABASE_URL", "AURIC_APP_DATABASE_URL", "AURIC_SYSTEM_DATABASE_URL"]) {
  const raw = process.env[name];
  if (raw) process.env[name] = withDb(new URL(raw), TEST_DB);
}
