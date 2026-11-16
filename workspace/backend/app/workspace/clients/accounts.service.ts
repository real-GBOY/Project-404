import { Inject, Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { Clock } from "@core/kernel/clock.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { IdentityService } from "@core/identity/application/identity-service.js";

/**
 * Accounts AURIC creates for people (team members, client users, the first administrator).
 *
 * - `provision` creates an active, verified account with a known password (the bootstrap administrator).
 * - `createPending` creates an account that cannot sign in yet: it gets an unguessable password nobody knows and
 *   stays `pending` until its owner accepts the invitation and chooses a password (`activate`).
 * - `setActive` deactivates (Core status `disabled`, every session revoked) or reactivates an account.
 *
 * Core identity has no admin-invite or deactivate call, so the status changes are a direct, audited update of the
 * Core `users` row; sign-in itself still goes through Core, which refuses non-active accounts.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly identity: IdentityService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async provision(input: { email: string; password: string; displayName?: string }, provisionedBy: string | null): Promise<{ id: string; email: string }> {
    const user = await this.identity.register({
      email: input.email,
      password: input.password,
      ...(input.displayName ? { displayName: input.displayName } : {}),
    });
    await this.setStatus(user.id, "active", true, provisionedBy, "workspace.account.provisioned");
    return { id: user.id, email: user.email };
  }

  async createPending(input: { email: string; displayName: string }, createdBy: string): Promise<{ id: string; email: string }> {
    const user = await this.identity.register({
      email: input.email,
      password: randomBytes(32).toString("base64url"),
      displayName: input.displayName,
    });
    await this.setStatus(user.id, "pending", false, createdBy, "workspace.account.invited");
    return { id: user.id, email: user.email };
  }

  /** The invitation was accepted: the person's own password, a verified email, an active account. */
  async activate(userId: string, password: string): Promise<void> {
    await runAsSystem(() => this.identity.setPassword(userId, password, userId));
    await this.setStatus(userId, "active", true, userId, "workspace.account.activated");
  }

  async setActive(userId: string, active: boolean, actorId: string): Promise<void> {
    await this.setStatus(userId, active ? "active" : "disabled", null, actorId, active ? "workspace.account.reactivated" : "workspace.account.deactivated");
    if (!active) await runAsSystem(() => this.identity.logoutAll(userId));
  }

  async status(userId: string): Promise<string | null> {
    return runAsSystem(async () => {
      const r = await currentExecutor().selectFrom("users").select("status").where("id", "=", userId).executeTakeFirst();
      return r?.status ?? null;
    });
  }

  private async setStatus(userId: string, status: "active" | "pending" | "disabled", verified: boolean | null, actorId: string | null, action: string) {
    await runAsSystem(() =>
      this.uow.transaction(async () => {
        await currentExecutor()
          .updateTable("users")
          .set({ status, ...(verified === true ? { email_verified_at: this.clock.now() } : {}) })
          .where("id", "=", userId)
          .execute();
        await this.audit.record({ actorId, actorType: actorId ? "user" : "system", action, resourceType: "user", resourceId: userId, after: { status } });
      }),
    );
  }
}
