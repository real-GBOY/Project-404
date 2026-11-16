import { describe, expect, it } from "vitest";
import { permKey } from "@workspace/workspace/shared/rbac.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";
import { INTERNAL_ONLY_PERMISSIONS, RETIRED_ROLES, WORKSPACE_ROLES } from "@workspace/workspace/shared/roles.js";

/** Pure checks on the permission model: no database needed. */
describe("workspace roles (v2)", () => {
  const known = new Set(WORKSPACE_PERMISSIONS.map(permKey));
  const role = (key: string) => WORKSPACE_ROLES.find((r) => r.key === key)!;

  it("has exactly three roles: admin, team member, client", () => {
    expect(WORKSPACE_ROLES.map((r) => r.key).sort()).toEqual(["client_user", "team_member", "workspace_admin"]);
  });

  it("gives the admin every Workspace permission", () => {
    for (const k of known) expect(role("workspace_admin").permissionKeys).toContain(k);
  });

  it("never gives the client role an internal permission", () => {
    expect(role("client_user").permissionKeys.filter((k) => INTERNAL_ONLY_PERMISSIONS.includes(k))).toEqual([]);
  });

  it("lets team members read and post on projects, but not manage anything", () => {
    const t = role("team_member").permissionKeys;
    expect(t).toEqual(expect.arrayContaining(["read:project", "read:update", "create:update"]));
    for (const k of ["create:project", "update:project", "manage_team:project", "manage:company", "manage:team", "read:company"]) expect(t).not.toContain(k);
  });

  it("maps every retired v1 role onto a v2 role", () => {
    for (const target of Object.values(RETIRED_ROLES)) expect(WORKSPACE_ROLES.some((r) => r.key === target)).toBe(true);
  });
});
