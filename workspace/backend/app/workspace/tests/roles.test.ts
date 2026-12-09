import { describe, expect, it } from "vitest";
import { permKey } from "@workspace/workspace/shared/rbac.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";
import { INTERNAL_ONLY_PERMISSIONS, RETIRED_ROLES, WORKSPACE_ROLES } from "@workspace/workspace/shared/roles.js";

/** Pure checks on the permission model: no database needed. */
describe("workspace roles (v3)", () => {
  const known = new Set(WORKSPACE_PERMISSIONS.map(permKey));
  const role = (key: string) => WORKSPACE_ROLES.find((r) => r.key === key)!;

  it("has exactly four roles: admin, project manager, team member, client", () => {
    expect(WORKSPACE_ROLES.map((r) => r.key).sort()).toEqual(["client_user", "project_manager", "team_member", "workspace_admin"]);
  });

  it("gives the admin every Workspace permission", () => {
    for (const k of known) expect(role("workspace_admin").permissionKeys).toContain(k);
  });

  it("never gives the client role an internal permission", () => {
    expect(role("client_user").permissionKeys.filter((k) => INTERNAL_ONLY_PERMISSIONS.includes(k))).toEqual([]);
  });

  it("never reuses Core's own permission keys (a Workspace role must not open Core's /api/files)", () => {
    for (const k of known) expect(["read:file", "upload:file", "delete:file"]).not.toContain(k);
  });

  it("lets team members work on tasks and post internal updates, but not manage, review, publish or share", () => {
    const t = role("team_member").permissionKeys;
    expect(t).toEqual(expect.arrayContaining(["read:project", "read:update", "create:update", "read:task", "update:task", "upload:project_file"]));
    for (const k of [
      "create:project", "update:project", "manage_team:project", "assign_manager:project", "publish:update",
      "create:task", "review:task", "share:project_file", "manage:deliverable", "publish:deliverable",
      "review:request", "manage:company", "manage:team", "read:company", "read:team",
    ]) expect(t).not.toContain(k);
  });

  it("lets project managers run their projects, but not companies, the team, invitations or PM assignment", () => {
    const m = role("project_manager").permissionKeys;
    expect(m).toEqual(expect.arrayContaining(["update:project", "manage_team:project", "create:task", "review:task", "publish:deliverable", "publish:update", "share:project_file", "review:request"]));
    for (const k of ["create:project", "assign_manager:project", "read:company", "manage:company", "manage:team"]) expect(m).not.toContain(k);
  });

  it("lets clients give feedback and submit requests, and nothing internal", () => {
    expect(role("client_user").permissionKeys).toEqual(expect.arrayContaining(["read:project", "read:project_file", "read:deliverable", "feedback:deliverable", "create:request"]));
  });

  it("maps every retired role onto a current role, and never retires the project manager", () => {
    expect(Object.keys(RETIRED_ROLES)).not.toContain("project_manager");
    for (const target of Object.values(RETIRED_ROLES)) expect(WORKSPACE_ROLES.some((r) => r.key === target)).toBe(true);
  });
});
