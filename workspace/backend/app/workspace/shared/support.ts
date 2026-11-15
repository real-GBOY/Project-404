import { requireOrganizationId } from "@core/kernel/tenant.js";
import type { Principal } from "@core/http/principal.js";
import { Forbidden } from "@core/kernel/errors.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "./ids.js";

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

/** True when the caller holds `action:resource`. Domain code decides on permissions, never on role keys. */
export const can = (p: Principal, key: string): boolean => p.permissions.includes(key);

export function requireCan(p: Principal, key: string, message = "You do not have access to this."): void {
  if (!can(p, key)) throw Forbidden("workspace.forbidden", message);
}

/** Staff (AURIC) see internal detail; clients never do. Expressed as a permission, not a role. */
export const isStaff = (p: Principal): boolean => can(p, "update:request");

/** Append to the project activity feed on the caller's transaction. */
export async function recordActivity(input: {
  projectId: string;
  actorId: string;
  kind: string;
  text: string;
  clientVisible?: boolean;
}): Promise<void> {
  await workspaceDb()
    .insertInto("workspace_activity")
    .values({
      id: workspaceId("wac"),
      organization_id: currentOrg(),
      project_id: input.projectId,
      actor_id: input.actorId,
      kind: input.kind,
      text: input.text,
      client_visible: input.clientVisible ?? true,
    })
    .execute();
}

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "item";
