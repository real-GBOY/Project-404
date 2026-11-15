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
import { WORKSPACE_ROLES } from "@workspace/workspace/shared/roles.js";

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

    log.info(
      { permissions: WORKSPACE_PERMISSIONS.length, roles: WORKSPACE_ROLES.map((r) => r.key) },
      "workspace RBAC seeded",
    );

    // Roles must exist before the first administrator is assigned one.
    await this.bootstrap.ensureInternalOrganization();
  }
}
