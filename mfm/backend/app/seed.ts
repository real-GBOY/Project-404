import { Inject, Injectable } from "@nestjs/common";
import { SeedService } from "@core/bootstrap/seed.service.js";
import { UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { seedRbacDefinitions } from "@core/rbac/application/seed.js";
import { RbacRepository } from "@core/rbac/infrastructure/rbac-repository.js";
import { MFM_PERMISSIONS } from "@mfm/mfm/permissions.js";
import { MFM_ROLES } from "@mfm/mfm/shared/roles.js";

const log = moduleLogger("mfm-app-seed");

/**
 * MFM application seed, mirroring Atlas's: Core's own seed first (Core permissions, the `admin`
 * wildcard role, notification templates), then MFM's permissions and business roles. Idempotent,
 * runs in system context. No demo data: MFM content is real content entered by the MFM team.
 */
@Injectable()
export class AppSeedService {
  constructor(
    private readonly coreSeed: SeedService,
    private readonly rbac: RbacRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async seed(): Promise<void> {
    await this.coreSeed.seed();
    await runAsSystem(() => seedRbacDefinitions(this.rbac, this.uow, { permissions: MFM_PERMISSIONS, roles: MFM_ROLES }));
    log.info({ permissions: MFM_PERMISSIONS.length, roles: MFM_ROLES.map((r) => r.key) }, "MFM RBAC seeded");
  }
}
