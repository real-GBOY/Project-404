import { randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { IAuditLogger, IUserProvider } from "@core/contracts/index.js";
import { Conflict, Forbidden, ValidationError } from "@core/kernel/errors.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { AUDIT_LOGGER, USER_PROVIDER } from "@core/kernel/tokens.js";
import { IdentityService } from "@core/identity/application/identity-service.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { currentExecutor, unitOfWork } from "@core/kernel/db/db.js";
import { sql } from "kysely";
import { AccessService } from "@mfm/mfm/shared/access.js";
import { MFM_ROLES } from "@mfm/mfm/shared/roles.js";

const ROLE_KEYS = MFM_ROLES.map((r) => r.key) as [string, ...string[]];
export const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    displayName: z.string().trim().min(1).max(120),
    roleKey: z.enum(ROLE_KEYS),
  })
  .strict();
export const changeRoleSchema = z.object({ roleKey: z.enum(ROLE_KEYS) }).strict();
export type InviteBody = z.infer<typeof inviteSchema>;

export interface TeamMember {
  userId: string;
  email: string | null;
  displayName: string | null;
  status: string | null;
  joinedAt: Date;
  roleKey: string | null;
  roleName: string | null;
}

/**
 * Team & members for the workspace, composed from Core (Identity, Organizations, RBAC). MFM adds
 * only the business rules: one MFM role per member, no removing or demoting the last owner, and
 * an invitation flow (Core deferred invitations): an account with an unguessable password nobody
 * knows, plus a "set your password" email.
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly identity: IdentityService,
    private readonly orgs: OrganizationService,
    private readonly rbac: RbacService,
    private readonly access: AccessService,
    @Inject(USER_PROVIDER) private readonly users: IUserProvider,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
  ) {}

  roles() {
    return MFM_ROLES.map((r) => ({ key: r.key, name: r.name, description: r.description, permissions: r.permissionKeys }));
  }

  async list(): Promise<TeamMember[]> {
    const org = requireOrganizationId();
    const members = await this.orgs.listMembers(org);
    return Promise.all(
      members.map(async (m) => {
        const user = await this.users.getUser(m.userId);
        const roles = await this.rbac.rolesForUser(m.userId, org);
        const mfm = roles.find((r) => ROLE_KEYS.includes(r.key));
        return {
          userId: m.userId,
          email: user?.email ?? null,
          displayName: user?.displayName ?? null,
          status: user?.status ?? null,
          joinedAt: m.joinedAt,
          roleKey: mfm?.key ?? null,
          roleName: mfm?.name ?? null,
        };
      }),
    );
  }

  /** Names only (no emails, roles or status), for showing who wrote or reviewed something. */
  async people(): Promise<{ userId: string; displayName: string | null }[]> {
    const members = await this.orgs.listMembers(requireOrganizationId());
    return Promise.all(members.map(async (m) => ({ userId: m.userId, displayName: (await this.users.getUser(m.userId))?.displayName ?? null })));
  }

  async invite(body: InviteBody, actorId: string): Promise<TeamMember> {
    const org = requireOrganizationId();
    const can = await this.access.for(actorId);
    if (!can("assign:role")) throw Forbidden("mfm.team.forbidden", "Inviting teammates requires permission to assign roles.");
    let userId: string;
    try {
      // Nobody ever learns this password; the invitee sets their own through the emailed link.
      const user = await this.identity.register({ email: body.email, password: randomBytes(32).toString("base64url"), displayName: body.displayName });
      userId = user.id;
    } catch (err) {
      if ((err as { code?: string }).code === "identity.email_taken") {
        throw Conflict("mfm.team.account_exists", "Someone with this email already has an account here. Ask support to add them.");
      }
      throw err;
    }
    // Core leaves a new account "pending" until its email is verified, and a pending account
    // cannot sign in. An invitee cannot sign in anyway until they set a password through the
    // link emailed to that address (the password above is random and never shown), so the
    // account is activated now; that reset link is the proof of the address. The email itself
    // is marked verified only if they also follow the verification link.
    await runAsSystem(() =>
      unitOfWork.transaction(() => sql`update users set status = 'active' where id = ${userId} and status = 'pending'`.execute(currentExecutor())),
    );
    await this.orgs.addMember({ organizationId: org, userId, actorId });
    await runAsSystem(() => this.rbac.assignRole(userId, body.roleKey, actorId, org));
    await this.identity.requestPasswordReset(body.email);
    await unitOfWork.transaction(() => this.audit.record({ actorId, action: "mfm.team.invited", resourceType: "user", resourceId: userId, metadata: { roleKey: body.roleKey } }));
    return (await this.list()).find((m) => m.userId === userId)!;
  }

  async changeRole(userId: string, roleKey: string, actorId: string): Promise<TeamMember> {
    const org = requireOrganizationId();
    const team = await this.list();
    const member = team.find((m) => m.userId === userId);
    if (!member) throw ValidationError("mfm.team.not_a_member", "That person is not in this workspace.");
    if (member.roleKey === "mfm_owner" && roleKey !== "mfm_owner" && team.filter((m) => m.roleKey === "mfm_owner").length === 1) {
      throw Conflict("mfm.team.last_owner", "The workspace needs at least one owner. Make someone else an owner first.");
    }
    for (const key of ROLE_KEYS) {
      if (key !== roleKey && member.roleKey === key) await runAsSystem(() => this.rbac.removeRole(userId, key, org));
    }
    if (member.roleKey !== roleKey) await runAsSystem(() => this.rbac.assignRole(userId, roleKey, actorId, org));
    await unitOfWork.transaction(() => this.audit.record({ actorId, action: "mfm.team.role_changed", resourceType: "user", resourceId: userId, before: { roleKey: member.roleKey }, after: { roleKey } }));
    return (await this.list()).find((m) => m.userId === userId)!;
  }

  async remove(userId: string, actorId: string): Promise<void> {
    const org = requireOrganizationId();
    if (userId === actorId) throw Conflict("mfm.team.remove_self", "You cannot remove yourself.");
    const team = await this.list();
    const member = team.find((m) => m.userId === userId);
    if (!member) throw ValidationError("mfm.team.not_a_member", "That person is not in this workspace.");
    if (member.roleKey === "mfm_owner" && team.filter((m) => m.roleKey === "mfm_owner").length === 1) {
      throw Conflict("mfm.team.last_owner", "The workspace needs at least one owner.");
    }
    if (member.roleKey) await runAsSystem(() => this.rbac.removeRole(userId, member.roleKey!, org));
    await this.orgs.removeMember(org, userId, actorId);
    await unitOfWork.transaction(() => this.audit.record({ actorId, action: "mfm.team.removed", resourceType: "user", resourceId: userId, before: { roleKey: member.roleKey } }));
  }
}
