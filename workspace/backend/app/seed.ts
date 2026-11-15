import { Injectable } from "@nestjs/common";
import { SeedService } from "@core/bootstrap/seed.service.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";

const log = moduleLogger("workspace-app-seed");

/**
 * Workspace application seed, mirroring `atlas/backend/app/seed.ts`. Runs Core's own seed (platform
 * permissions, the `admin` wildcard role, notification templates). Workspace's own permissions and
 * roles are registered here once the domain lands (Phase 2). Idempotent; called from `main.ts` after
 * `migrateToLatest`.
 */
@Injectable()
export class AppSeedService {
  constructor(private readonly coreSeed: SeedService) {}

  async seed(): Promise<void> {
    await this.coreSeed.seed();
    log.info("core seed complete");
  }
}
