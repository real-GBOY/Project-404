import { describe, expect, it } from "vitest";
import { permKey } from "@workspace/workspace/shared/rbac.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";
import { INTERNAL_ONLY_PERMISSIONS, WORKSPACE_ROLES } from "@workspace/workspace/shared/roles.js";

/** Pure checks on the permission model: no database needed. */
describe("workspace roles", () => {
  const known = new Set(WORKSPACE_PERMISSIONS.map(permKey));
  const byKey = (key: string) => WORKSPACE_ROLES.find((r) => r.key === key)!;
  const internalRoles = WORKSPACE_ROLES.filter((r) => r.audience === "internal");
  const clientRoles = WORKSPACE_ROLES.filter((r) => r.audience === "client");

  it("defines three internal roles and two client roles", () => {
    expect(internalRoles.map((r) => r.key).sort()).toEqual(["project_manager", "team_member", "workspace_admin"]);
    expect(clientRoles.map((r) => r.key).sort()).toEqual(["client_admin", "client_member"]);
  });

  it("has unique permission and role keys", () => {
    expect(known.size).toBe(WORKSPACE_PERMISSIONS.length);
    expect(new Set(WORKSPACE_ROLES.map((r) => r.key)).size).toBe(WORKSPACE_ROLES.length);
  });

  it("never gives a client role any internal-only permission", () => {
    for (const role of clientRoles) {
      const leaked = role.permissionKeys.filter((k) => INTERNAL_ONLY_PERMISSIONS.includes(k));
      expect(leaked, `${role.key} must not hold internal permissions`).toEqual([]);
    }
  });

  it("only references Workspace permissions that exist (Core permissions use Core's own keys)", () => {
    const workspaceResources = new Set(WORKSPACE_PERMISSIONS.map((p) => p.resource));
    for (const role of WORKSPACE_ROLES) {
      for (const k of role.permissionKeys) {
        const resource = k.split(":")[1]!;
        if (workspaceResources.has(resource)) expect(known.has(k), `${role.key}: ${k}`).toBe(true);
      }
    }
  });

  it("lets only clients' administrators approve deliverables, and never lets clients decide scope", () => {
    expect(byKey("client_admin").permissionKeys).toContain("approve:deliverable");
    expect(byKey("client_member").permissionKeys).not.toContain("approve:deliverable");
    for (const role of clientRoles) expect(role.permissionKeys).not.toContain("review:request");
  });

  it("keeps publishing and scope decisions with project managers and administrators", () => {
    for (const key of ["publish:update", "publish:deliverable", "review:request"]) {
      expect(byKey("project_manager").permissionKeys).toContain(key);
      expect(byKey("workspace_admin").permissionKeys).toContain(key);
      expect(byKey("team_member").permissionKeys).not.toContain(key);
    }
  });

  it("gives every client role the ability to submit requests but not edit projects", () => {
    for (const role of clientRoles) {
      expect(role.permissionKeys).toContain("create:request");
      expect(role.permissionKeys).not.toContain("update:project");
    }
  });
});
