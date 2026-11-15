import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { Clock } from "@core/kernel/clock.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { IdentityService } from "@core/identity/application/identity-service.js";

/**
 * Accounts that AURIC itself provisions (the first administrator, and client contacts that staff add).
 * Core's sign-in is gated on a verified email, and verification is a link the person clicks. For an account
 * AURIC creates for a named person the address is vouched for by AURIC, so it is recorded as verified at
 * creation, attributed to whoever provisioned it, and audited. Self-service sign-up is a separate Core setting
 * (`AURIC_SELF_SIGNUP`) and is unaffected.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly identity: IdentityService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async provision(
    input: { email: string; password: string; displayName?: string },
    provisionedBy: string | null,
  ): Promise<{ id: string; email: string }> {
    const user = await this.identity.register({
      email: input.email,
      password: input.password,
      ...(input.displayName ? { displayName: input.displayName } : {}),
    });
    await runAsSystem(() =>
      this.uow.transaction(async () => {
        await currentExecutor()
          .updateTable("users")
          .set({ email_verified_at: this.clock.now(), status: "active" })
          .where("id", "=", user.id)
          .execute();
        await this.audit.record({
          actorId: provisionedBy,
          actorType: provisionedBy ? "user" : "system",
          action: "workspace.account.provisioned",
          resourceType: "user",
          resourceId: user.id,
        });
      }),
    );
    return { id: user.id, email: user.email };
  }
}
