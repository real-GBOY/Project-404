import { Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { currentExecutor } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { AccountsService } from "./accounts.service.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";

const log = moduleLogger("workspace-bootstrap");

/**
 * Creates AURIC's own internal organization (marked `settings.workspaceKind = 'internal'`, which is what the
 * database uses to recognise staff) and its first administrator. Idempotent. Credentials come from the
 * environment and are never defaulted: with no `AURIC_BOOTSTRAP_ADMIN_EMAIL` / `_PASSWORD` set, nothing
 * is created and a fresh install simply has no staff yet.
 */
@Injectable()
export class BootstrapService {
  constructor(
    private readonly orgs: OrganizationService,
    private readonly rbac: RbacService,
    private readonly accounts: AccountsService,
  ) {}

  async ensureInternalOrganization(): Promise<{ organizationId: string; created: boolean } | null> {
    const email = process.env.AURIC_BOOTSTRAP_ADMIN_EMAIL;
    const password = process.env.AURIC_BOOTSTRAP_ADMIN_PASSWORD;

    return runAsSystem(async () => {
      const existing = await sql<{ id: string }>`
        select id from organizations where settings ->> 'workspaceKind' = 'internal' limit 1`.execute(currentExecutor());
      if (existing.rows[0]) return { organizationId: existing.rows[0].id, created: false };
      if (!email || !password) {
        log.warn("no internal AURIC organization yet; set AURIC_BOOTSTRAP_ADMIN_EMAIL and AURIC_BOOTSTRAP_ADMIN_PASSWORD to create it");
        return null;
      }

      const user = await this.accounts.provision({ email, password, displayName: "AURIC Administrator" }, null);
      const org = await this.orgs.createOrganization({
        name: "AURIC",
        slug: "auric",
        createdBy: user.id,
        settings: { workspaceKind: "internal" },
      });
      await this.rbac.assignRole(user.id, "workspace_admin", user.id, org.id);
      log.info({ organizationId: org.id }, "internal AURIC organization created");
      return { organizationId: org.id, created: true };
    });
  }
}
