import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { Conflict, NotFound, ValidationError } from "@core/kernel/errors.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { Clock } from "@core/kernel/clock.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { Notifier } from "../shared/notifier.js";
import { systemDb } from "../shared/support.js";
import { AccountsService } from "./accounts.service.js";

export type InvitationRole = "workspace_admin" | "project_manager" | "team_member" | "client_user";
export type InvitationStatus = "pending" | "accepted" | "expired" | "revoked";

const DEFAULT_TTL_DAYS = 7;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const ROLE_LABEL: Record<InvitationRole, string> = {
  workspace_admin: "an administrator",
  project_manager: "a project manager",
  team_member: "a team member",
  client_user: "a client",
};

/**
 * Invitations: how a person AURIC adds gets into the workspace. The admin creates the account (pending) and an
 * invitation; the person opens the link, chooses a password, and the account becomes active.
 *
 * - The token is 32 random bytes; only its SHA-256 is stored. It works once and expires (7 days by default).
 * - The role and organization come from the invitation, never from the person accepting it.
 * - A new invitation for the same person revokes the previous one; an admin can revoke one explicitly.
 * - A project manager's invitation can carry projects; accepting it makes them manager of those projects.
 * - The link is emailed only when an SMTP transport is configured. Otherwise the admin copies it, and the API says
 *   so (`emailSent: false`) instead of pretending.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly accounts: AccountsService,
    private readonly notifier: Notifier,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Issue a link for `userId` (runs in the AURIC organization, as the admin). Returns the raw token once. */
  async issue(
    input: { userId: string; email: string; name?: string; targetOrganizationId: string; organizationName?: string; roleKey: InvitationRole; auricOrgId: string; projectIds?: string[]; ttlDays?: number },
    actorId: string,
  ) {
    const token = randomBytes(32).toString("base64url");
    const ttl = input.ttlDays ?? DEFAULT_TTL_DAYS;
    const expiresAt = new Date(this.clock.now().getTime() + ttl * 86_400_000);
    const id = workspaceId("wiv");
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
          id,
          organization_id: input.auricOrgId,
          user_id: input.userId,
          target_organization_id: input.targetOrganizationId,
          role_key: input.roleKey,
          email: input.email,
          token_hash: hash(token),
          expires_at: expiresAt,
          project_ids: input.roleKey === "project_manager" ? (input.projectIds ?? []) : [],
          created_by: actorId,
        })
        .execute();
      await this.audit.record({ actorId, action: "workspace.invitation.issued", resourceType: "user", resourceId: input.userId, after: { roleKey: input.roleKey, expiresAt, projects: input.projectIds?.length ?? 0 } });
    });

    const link = this.notifier.url(`#/invite/${token}`);
    const emailSent = await this.notifier.email(
      input.userId,
      "You're invited to AURIC Workspace",
      `Hello${input.name ? ` ${input.name}` : ""},\n\nAURIC invited you to ${input.organizationName ?? "AURIC Workspace"} as ${ROLE_LABEL[input.roleKey]}.\nChoose your password here (the link works once and expires on ${expiresAt.toUTCString()}):\n\n${link}`,
    );
    if (emailSent) {
      await this.uow.transaction(() => workspaceDb().updateTable("workspace_invitations").set({ email_sent_at: this.clock.now() }).where("id", "=", id).execute());
    }
    return { id, token, link, expiresAt: expiresAt.toISOString(), emailSent };
  }

  /** Every invitation AURIC has issued (admin, AURIC organization), with its status. */
  async list() {
    const rows = await readInTenant(() =>
      workspaceDb()
        .selectFrom("workspace_invitations")
        .select(["id", "user_id", "target_organization_id", "role_key", "email", "expires_at", "accepted_at", "revoked_at", "email_sent_at", "project_ids", "created_by", "created_at"])
        .orderBy("created_at", "desc")
        .limit(500)
        .execute(),
    );
    if (!rows.length) return [];
    // Names and organizations for rows the admin already reached through row-level security.
    const people = await sql<{ id: string; display_name: string | null }>`select id, display_name from users where id = any(${[...new Set(rows.map((r) => r.user_id))]})`.execute(systemDb());
    const orgs = await sql<{ id: string; name: string }>`select id, name from organizations where id = any(${[...new Set(rows.map((r) => r.target_organization_id))]})`.execute(systemDb());
    const nameOf = new Map(people.rows.map((u) => [u.id, u.display_name]));
    const orgOf = new Map(orgs.rows.map((o) => [o.id, o.name]));
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: nameOf.get(r.user_id) ?? r.email,
      email: r.email,
      role: r.role_key,
      organizationId: r.target_organization_id,
      organizationName: orgOf.get(r.target_organization_id) ?? null,
      status: this.status(r),
      expiresAt: new Date(r.expires_at).toISOString(),
      acceptedAt: r.accepted_at ? new Date(r.accepted_at).toISOString() : null,
      emailSent: r.email_sent_at != null,
      projectIds: r.project_ids,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  /** One invitation (admin). */
  async get(id: string) {
    const row = await readInTenant(() => workspaceDb().selectFrom("workspace_invitations").selectAll().where("id", "=", id).executeTakeFirst());
    if (!row) throw NotFound("workspace.invitation_not_found", "Invitation not found.");
    return row;
  }

  /** Revoke a pending invitation: its link stops working at once. */
  async revoke(id: string, actorId: string) {
    return this.uow.transaction(async () => {
      const row = await workspaceDb().selectFrom("workspace_invitations").selectAll().where("id", "=", id).executeTakeFirst();
      if (!row) throw NotFound("workspace.invitation_not_found", "Invitation not found.");
      const status = this.status(row);
      if (status !== "pending") throw Conflict("workspace.invitation_not_pending", `This invitation is already ${status}.`);
      await workspaceDb().updateTable("workspace_invitations").set({ revoked_at: this.clock.now() }).where("id", "=", id).execute();
      await this.audit.record({ actorId, action: "workspace.invitation.revoked", resourceType: "user", resourceId: row.user_id, after: { invitationId: id } });
      return { id, status: "revoked" as InvitationStatus };
    });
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

  /** Public: accept the invitation by choosing a password. The account becomes active with the invited role only. */
  async accept(token: string, password: string) {
    if (password.length < 12) throw ValidationError("workspace.password_short", "Choose a password of at least 12 characters.");
    const inv = await this.find(token);
    // Claim the invitation first, so it is single use even when two requests race: only one can mark it accepted.
    await runAsSystem(() =>
      this.uow.transaction(async () => {
        const done = await workspaceDb()
          .updateTable("workspace_invitations")
          .set({ accepted_at: this.clock.now() })
          .where("id", "=", inv.id)
          .where("accepted_at", "is", null)
          .where("revoked_at", "is", null)
          .executeTakeFirst();
        if (Number(done.numUpdatedRows) === 0) throw Conflict("workspace.invitation_used", "This invitation was already used. Sign in instead.");
      }),
    );
    try {
      await this.accounts.activate(inv.user_id, password);
    } catch (e) {
      // Activation failed (e.g. a password the policy refuses): give the link back so the person can retry.
      await runAsSystem(() => this.uow.transaction(() => workspaceDb().updateTable("workspace_invitations").set({ accepted_at: null }).where("id", "=", inv.id).execute()));
      throw e;
    }
    await runAsSystem(() =>
      this.uow.transaction(async () => {
        if (inv.role_key === "project_manager" && inv.project_ids.length) await this.applyManagerProjects(inv.user_id, inv.project_ids, inv.created_by);
        await this.audit.record({ actorId: inv.user_id, action: "workspace.invitation.accepted", resourceType: "user", resourceId: inv.user_id });
      }),
    );
    return { email: inv.email, organizationId: inv.target_organization_id, role: inv.role_key };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private status(r: { accepted_at: Date | string | null; revoked_at: Date | string | null; expires_at: Date | string }): InvitationStatus {
    if (r.accepted_at) return "accepted";
    if (r.revoked_at) return "revoked";
    if (new Date(r.expires_at) < this.clock.now()) return "expired";
    return "pending";
  }

  /** Make a new project manager the manager of the projects their invitation named (system context, at acceptance). */
  private async applyManagerProjects(userId: string, projectIds: string[], invitedBy: string) {
    const db = workspaceDb();
    const projects = await db.selectFrom("workspace_projects").select(["id", "organization_id", "lead_user_id"]).where("id", "in", projectIds).execute();
    for (const p of projects) {
      await db
        .insertInto("workspace_project_members")
        .values({ id: workspaceId("wpm"), organization_id: p.organization_id, project_id: p.id, user_id: userId, responsibility: "Project manager", project_role: "manager", added_by: invitedBy })
        .onConflict((oc) => oc.columns(["project_id", "user_id"]).doUpdateSet({ project_role: "manager" }))
        .execute();
      if (!p.lead_user_id) await db.updateTable("workspace_projects").set({ lead_user_id: userId }).where("id", "=", p.id).execute();
    }
  }

  private async find(token: string) {
    if (!token || token.length < 20) throw NotFound("workspace.invitation_not_found", "This invitation link is not valid.");
    const row = await runAsSystem(async () => {
      const r = await sql<{
        id: string; user_id: string; email: string; role_key: InvitationRole; target_organization_id: string; expires_at: Date;
        accepted_at: Date | null; revoked_at: Date | null; display_name: string | null; org_name: string; project_ids: string[]; created_by: string;
      }>`
        select i.id, i.user_id, i.email, i.role_key, i.target_organization_id, i.expires_at, i.accepted_at, i.revoked_at,
               i.project_ids, i.created_by, u.display_name, o.name as org_name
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
