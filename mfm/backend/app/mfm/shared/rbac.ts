/**
 * RBAC building blocks for MFM. `PermissionDefinition` / `permKey` are Core's, re-exported so MFM
 * modules keep one local import. Key format: `"<action>:<resource>"`.
 */
export type { PermissionDefinition } from "@core/rbac/domain/permission.js";
export type { RoleSeed } from "@core/rbac/domain/role.js";
export { permKey } from "@core/rbac/domain/permission.js";
