import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor } from "@core/kernel/db/db.js";
import { Conflict, NotFound, ValidationError } from "@core/kernel/errors.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { Clock } from "@core/kernel/clock.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { AccountsService } from "./accounts.service.js";

const TTL_DAYS = 7;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Invitations: how a person AURIC adds gets into the workspace. The admin creates the account (pending) and gets a
 * one-time link; the person opens it, chooses a password, and the account becomes active. Only the token's hash is
 * stored. A new invitation for the same person revokes the previous one.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly accounts: AccountsService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Issue a link for `userId` (runs in the AURIC organization, as the admin). Returns the raw token once. */
  async issue(input: { userId: string; email: string; targetOrganizationId: string; roleKey: "workspace_admin" | "team_member" | "client_user"; auricOrgId: string }, actorId: string) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.clock.now().getTime() + TTL_DAYS * 86_400_000);
    await this.uow.transaction(async () => {
      await workspaceDb()
        .updateTable("workspace_invitations")
        .set({ revoked_at: this.clock.now() })
        .where("user_id", "=", input.userId)
        .where("accepted_at", "is", null)
        .where("revoked_at", "is", null)
        .execute();
      await workspaceDb()
        .insertInto("workspace_invitations")
        .values({
          id: workspaceId("wiv"),
          organization_id: input.auricOrgId,
          user_id: input.userId,
          target_organization_id: input.targetOrganizationId,
          role_key: input.roleKey,
          email: input.email,
          token_hash: hash(token),
          expires_at: expiresAt,
          created_by: actorId,
        })
        .execute();
      await this.audit.record({ actorId, action: "workspace.invitation.issued", resourceType: "user", resourceId: input.userId, after: { roleKey: input.roleKey, expiresAt } });
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  /** Public: what an invitation link is for, so the page can greet the person. Never reveals the token. */
  async describe(token: string) {
    const inv = await this.find(token);
    return {
      email: inv.email,
      name: inv.display_name ?? inv.email,
      organizationName: inv.org_name,
      role: inv.role_key,
      expiresAt: new Date(inv.expires_at).toISOString(),
    };
  }

  /** Public: accept the invitation by choosing a password. The account becomes active. */
  async accept(token: string, password: string) {
    if (password.length < 12) throw ValidationError("workspace.password_short", "Choose a password of at least 12 characters.");
    const inv = await this.find(token);
    await this.accounts.activate(inv.user_id, password);
    await runAsSystem(() =>
      this.uow.transaction(async () => {
        await workspaceDb().updateTable("workspace_invitations").set({ accepted_at: this.clock.now() }).where("id", "=", inv.id).execute();
        await this.audit.record({ actorId: inv.user_id, action: "workspace.invitation.accepted", resourceType: "user", resourceId: inv.user_id });
      }),
    );
    return { email: inv.email, organizationId: inv.target_organization_id };
  }

  private async find(token: string) {
    if (!token || token.length < 20) throw NotFound("workspace.invitation_not_found", "This invitation link is not valid.");
    const row = await runAsSystem(async () => {
      const r = await sql<{
        id: string; user_id: string; email: string; role_key: string; target_organization_id: string; expires_at: Date;
        accepted_at: Date | null; revoked_at: Date | null; display_name: string | null; org_name: string;
      }>`
        select i.id, i.user_id, i.email, i.role_key, i.target_organization_id, i.expires_at, i.accepted_at, i.revoked_at,
               u.display_name, o.name as org_name
          from workspace_invitations i
          join users u on u.id = i.user_id
          join organizations o on o.id = i.target_organization_id
         where i.token_hash = ${hash(token)}`.execute(currentExecutor());
      return r.rows[0];
    });
    if (!row || row.revoked_at) throw NotFound("workspace.invitation_not_found", "This invitation link is not valid. Ask AURIC for a new one.");
    if (row.accepted_at) throw Conflict("workspace.invitation_used", "This invitation was already used. Sign in instead.");
    if (new Date(row.expires_at) < this.clock.now()) throw Conflict("workspace.invitation_expired", "This invitation has expired. Ask AURIC for a new one.");
    return row;
  }
}
