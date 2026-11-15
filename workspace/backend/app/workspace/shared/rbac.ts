import type { RoleSeed as CoreRoleSeed } from "@core/rbac/domain/role.js";

/**
 * RBAC building blocks for the Workspace domain. `PermissionDefinition` and `permKey` are Core's
 * (`core/rbac/domain`), re-exported so `app/workspace` modules keep one stable local import.
 * Permission key format: `"<action>:<resource>"`.
 */
export type { PermissionDefinition } from "@core/rbac/domain/permission.js";
export { permKey } from "@core/rbac/domain/permission.js";

/**
 * Who a role is for. AURIC staff roles and client roles are separate by design: they hold disjoint sets
 * of Workspace permissions, and a client user is never granted an internal role (enforced again by the
 * membership use cases in the API phase).
 */
export type RoleAudience = "internal" | "client";

/** A role Workspace seeds into Core RBAC on boot: Core's `RoleSeed` plus its audience. */
export interface RoleSeed extends CoreRoleSeed {
  audience: RoleAudience;
}
