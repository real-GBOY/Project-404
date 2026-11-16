import { Inject, Injectable } from "@nestjs/common";
import { SeedService } from "@core/bootstrap/seed.service.js";
import { UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { seedRbacDefinitions } from "@core/rbac/application/seed.js";
import { RbacRepository } from "@core/rbac/infrastructure/rbac-repository.js";
import { BootstrapService } from "@workspace/workspace/clients/bootstrap.service.js";
import { WORKSPACE_PERMISSIONS } from "@workspace/workspace/permissions.js";
import { RETIRED_ROLES, WORKSPACE_ROLES } from "@workspace/workspace/shared/roles.js";
import { sql } from "kysely";
import { currentExecutor } from "@core/kernel/db/db.js";

const log = moduleLogger("workspace-app-seed");

/**
 * Workspace application seed, mirroring `atlas/backend/app/seed.ts`. Runs Core's own seed first
 * (platform permissions, the `admin` wildcard role, notification templates), then registers the
 * Workspace permissions and its five global roles (three internal, two client). Idempotent, runs in
 * system context; called from `main.ts` after `migrateToLatest`.
 */
@Injectable()
export class AppSeedService {
  constructor(
    private readonly coreSeed: SeedService,
    private readonly rbac: RbacRepository,
    private readonly bootstrap: BootstrapService,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async seed(): Promise<void> {
    await this.coreSeed.seed();

    await runAsSystem(() =>
      seedRbacDefinitions(this.rbac, this.uow, { permissions: WORKSPACE_PERMISSIONS, roles: WORKSPACE_ROLES }),
    );

    await runAsSystem(() => this.uow.transaction(() => this.retireV1Roles()));

    log.info(
      { permissions: WORKSPACE_PERMISSIONS.length, roles: WORKSPACE_ROLES.map((r) => r.key) },
      "workspace RBAC seeded",
    );

    // Roles must exist before the first administrator is assigned one.
    await this.bootstrap.ensureInternalOrganization();
  }

  /**
   * Core's RBAC seed only ever adds. v2 has three roles, so: move holders of the retired v1 roles to their v2 role,
   * delete the retired roles, and take away permissions a v2 role no longer has. Idempotent.
   */
  private async retireV1Roles(): Promise<void> {
    const db = currentExecutor();
    for (const [oldKey, newKey] of Object.entries(RETIRED_ROLES)) {
      await sql`
        insert into user_roles (user_id, role_id, organization_id, granted_at, granted_by)
        select ur.user_id, t.id, ur.organization_id, now(), ur.granted_by
          from user_roles ur
          join roles r on r.id = ur.role_id and r.key = ${oldKey}
          join roles t on t.key = ${newKey}
        on conflict do nothing`.execute(db);
      await sql`delete from roles where key = ${oldKey}`.execute(db);
    }
    for (const role of WORKSPACE_ROLES) {
      await sql`
        delete from role_permissions rp
         using roles r, permissions p
         where rp.role_id = r.id and rp.permission_id = p.id
           and r.key = ${role.key}
           and not (p.key = any(${role.permissionKeys}))`.execute(db);
    }
  }
}
