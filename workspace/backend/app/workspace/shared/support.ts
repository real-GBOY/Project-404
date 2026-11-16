import { sql } from "kysely";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import type { Principal } from "@core/http/principal.js";
import { getDb } from "@core/kernel/db/db.js";

/** Convert a snake_case row from Kysely into the camelCase JSON the API returns. */
export function camel<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  }
  return out;
}

export const camelAll = <T extends Record<string, unknown>>(rows: T[]) => rows.map(camel);

export const currentOrg = (): string => requireOrganizationId();

/**
 * Core's system connection (RLS bypassed), for lookups of Core tables (users, organizations, memberships) whose
 * rows the caller is already entitled to by an earlier RLS-filtered query or by an admin-only endpoint. Using the
 * pool directly (not the ambient transaction) keeps these reads off the caller's tenant-scoped transaction.
 */
export const systemDb = () => getDb("system");

/** True when the caller holds `action:resource`. Domain code decides on permissions, never on role keys. */
export const can = (p: Principal, key: string): boolean => p.permissions.includes(key) || p.permissions.includes("*:*");

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "item";

export interface PersonName {
  id: string;
  name: string;
  email: string;
  status: string;
}

/**
 * Names for user ids the caller is already allowed to see referenced (team members on a visible project, authors of
 * visible updates). Core's users table is not tenant-scoped data, so this reads it on the system connection, and
 * only ever for ids that came out of a row-level-security-filtered query.
 */
export async function namesFor(ids: (string | null | undefined)[]): Promise<Map<string, PersonName>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map();
  const r = await sql<{ id: string; display_name: string | null; email: string; status: string }>`
    select id, display_name, email, status from users where id = any(${unique})`.execute(systemDb());
  return new Map(r.rows.map((u) => [u.id, { id: u.id, name: u.display_name || u.email, email: u.email, status: u.status }]));
}
