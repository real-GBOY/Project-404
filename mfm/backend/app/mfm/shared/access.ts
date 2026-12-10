import { Inject, Injectable } from "@nestjs/common";
import type { IPermissionProvider } from "@core/contracts/index.js";
import { permissionMatches } from "@core/rbac/domain/permission.js";
import { PERMISSION_PROVIDER } from "@core/kernel/tokens.js";
import { readInTenant } from "@core/kernel/db/db.js";

export type Can = (permissionKey: string) => boolean;

/**
 * Live permission checks inside use cases, for decisions a route guard cannot make alone
 * (workflow actions, "edit own" vs "edit any"). Reads the actor's current grants in the active
 * organization through Core RBAC, never the possibly-stale token claims.
 */
@Injectable()
export class AccessService {
  constructor(@Inject(PERMISSION_PROVIDER) private readonly permissions: IPermissionProvider) {}

  async for(userId: string): Promise<Can> {
    // Role assignments are tenant-scoped under RLS, which only sees rows inside a transaction
    // that carries the tenant; readInTenant opens one (or joins the caller's).
    const held = await readInTenant(() => this.permissions.permissionsFor(userId));
    return (key: string) => {
      const i = key.indexOf(":");
      const action = key.slice(0, i);
      const resource = key.slice(i + 1);
      return held.some((h) => permissionMatches(h, action, resource));
    };
  }
}
