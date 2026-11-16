import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { Conflict, NotFound, ValidationError } from "@core/kernel/errors.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, currentOrg, systemDb } from "../shared/support.js";
import { AccountsService } from "./accounts.service.js";
import { InvitationsService } from "./invitations.service.js";

export type StaffRole = "workspace_admin" | "team_member";

type MemberRow = { user_id: string; email: string; display_name: string | null; status: string; role: string | null; invite_expires: Date | null };

/**
 * Companies, the people at each company, and the AURIC team. Admin-only; runs in the AURIC organization.
 *
 * A company is a Core organization (it holds its users and projects) plus AURIC's own record of it (name, contact
 * details, private notes). People are Core users with a membership and one Workspace role: client users in their
 * company's organization, team members and admins in AURIC's. Everyone joins through an invitation link.
 */
@Injectable()
export class PeopleService {
  constructor(
    private readonly orgs: OrganizationService,
    private readonly rbac: RbacService,
    private readonly accounts: AccountsService,
    private readonly invitations: InvitationsService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  // ── Companies ──────────────────────────────────────────────────────────────

  async listCompanies() {
    return readInTenant(async () => {
      const companies = await workspaceDb().selectFrom("workspace_companies").selectAll().orderBy("name").execute();
      // Admin row-level security reaches every company's projects, so these counts come straight from the tables.
      const counts = await sql<{ organization_id: string; projects: string; active: string; avg: string | null }>`
        select organization_id, count(*) as projects,
               count(*) filter (where status in ('planning', 'in_progress')) as active,
               round(avg(progress_pct)) as avg
          from workspace_projects group by organization_id`.execute(currentExecutor());
      const byOrg = new Map(counts.rows.map((c) => [c.organization_id, c]));
      const users = await this.memberCounts(companies.map((c) => c.client_organization_id));
      return companies.map((c) => {
        const k = byOrg.get(c.client_organization_id);
        return {
          ...camel(c),
          projects: Number(k?.projects ?? 0),
          activeProjects: Number(k?.active ?? 0),
          averageProgress: k?.avg != null ? Number(k.avg) : null,
          users: users.get(c.client_organization_id) ?? 0,
        };
      });
    });
  }

  async getCompany(id: string) {
    const company = await readInTenant(() => workspaceDb().selectFrom("workspace_companies").selectAll().where("id", "=", id).executeTakeFirst());
    if (!company) throw NotFound("workspace.company_not_found", "Company not found.");
    return company;
  }

  async companyDetail(id: string) {
    const c = await this.getCompany(id);
    const [users, projects] = await Promise.all([
      this.members(c.client_organization_id, "client_user"),
      readInTenant(() =>
        workspaceDb()
          .selectFrom("workspace_projects")
          .select(["id", "name", "status", "progress_pct", "due_on", "mission_no"])
          .where("organization_id", "=", c.client_organization_id)
          .orderBy("created_at", "desc")
          .execute(),
      ),
    ]);
    return { ...camel(c), users, projects: projects.map(camel) };
  }

  async createCompany(input: { name: string; website?: string; contactEmail?: string; phone?: string; notes?: string }, actorId: string) {
    const auricOrg = currentOrg();
    const org = await this.orgs.createOrganization({ name: input.name, settings: { workspaceKind: "client" } });
    return this.uow.transaction(async () => {
      const row = await workspaceDb()
        .insertInto("workspace_companies")
        .values({
          id: workspaceId("wcl"),
          organization_id: auricOrg,
          client_organization_id: org.id,
          name: input.name,
          website: input.website ?? "",
          contact_email: input.contactEmail ?? "",
          phone: input.phone ?? "",
          notes: input.notes ?? "",
          account_manager_id: actorId,
          created_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.company.created", resourceType: "workspace_company", resourceId: row.id, after: { name: row.name } });
      return camel(row);
    });
  }

  async updateCompany(id: string, patch: { name?: string; website?: string; contactEmail?: string; phone?: string; notes?: string; status?: "active" | "paused" | "archived" }, actorId: string) {
    return this.uow.transaction(async () => {
      const before = await workspaceDb().selectFrom("workspace_companies").selectAll().where("id", "=", id).executeTakeFirst();
      if (!before) throw NotFound("workspace.company_not_found", "Company not found.");
      const set: Record<string, unknown> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.website !== undefined) set.website = patch.website;
      if (patch.contactEmail !== undefined) set.contact_email = patch.contactEmail;
      if (patch.phone !== undefined) set.phone = patch.phone;
      if (patch.notes !== undefined) set.notes = patch.notes;
      if (patch.status !== undefined) set.status = patch.status;
      const after = await workspaceDb().updateTable("workspace_companies").set(set as never).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      if (patch.name && patch.name !== before.name) {
        await runAsSystem(() => currentExecutor().updateTable("organizations").set({ name: patch.name! }).where("id", "=", before.client_organization_id).execute());
      }
      await this.audit.record({ actorId, action: "workspace.company.updated", resourceType: "workspace_company", resourceId: id, before, after });
      return camel(after);
    });
  }

  // ── People at a company ───────────────────────────────────────────────────

  /** Create a client user for a company and return their invitation link token. */
  async inviteCompanyUser(companyId: string, input: { name: string; email: string }, actorId: string) {
    const c = await this.getCompany(companyId);
    return this.invitePerson({ ...input, organizationId: c.client_organization_id, role: "client_user" }, actorId);
  }

  async companyUser(companyId: string, userId: string) {
    const c = await this.getCompany(companyId);
    const m = (await this.members(c.client_organization_id, "client_user")).find((x) => x.userId === userId);
    if (!m) throw NotFound("workspace.user_not_found", "That person is not a user of this company.");
    return { company: c, member: m };
  }

  async removeCompanyUser(companyId: string, userId: string, actorId: string) {
    const { company } = await this.companyUser(companyId, userId);
    await runAsSystem(async () => {
      await this.rbac.removeRole(userId, "client_user", company.client_organization_id).catch(() => undefined);
      await this.orgs.removeMember(company.client_organization_id, userId, actorId);
    });
  }

  // ── The AURIC team ─────────────────────────────────────────────────────────

  listTeam() {
    return this.members(currentOrg(), null);
  }

  async inviteTeamMember(input: { name: string; email: string; role: StaffRole }, actorId: string) {
    return this.invitePerson({ name: input.name, email: input.email, organizationId: currentOrg(), role: input.role }, actorId);
  }

  async setTeamRole(userId: string, role: StaffRole, actorId: string) {
    const auricOrg = currentOrg();
    await this.requireMember(auricOrg, userId);
    if (role === "team_member" && userId === actorId) throw ValidationError("workspace.own_role", "You cannot remove your own admin role.");
    const other: StaffRole = role === "workspace_admin" ? "team_member" : "workspace_admin";
    await runAsSystem(async () => {
      await this.rbac.assignRole(userId, role, actorId, auricOrg).catch((e: unknown) => {
        if (!String((e as Error).message).toLowerCase().includes("already")) throw e;
      });
      await this.rbac.removeRole(userId, other, auricOrg).catch(() => undefined);
    });
  }

  /** Deactivate or reactivate anyone AURIC manages (team members, client users). */
  async setActive(userId: string, active: boolean, actorId: string) {
    if (!active && userId === actorId) throw ValidationError("workspace.own_account", "You cannot deactivate your own account.");
    await this.accounts.setActive(userId, active, actorId);
  }

  /** A new link for someone who has not activated their account yet. */
  async resendInvite(organizationId: string, userId: string, actorId: string) {
    const member = (await this.members(organizationId, null)).find((m) => m.userId === userId);
    if (!member) throw NotFound("workspace.user_not_found", "Person not found.");
    if (member.status !== "pending") throw Conflict("workspace.already_active", "This person has already activated their account.");
    const role = (member.role ?? "client_user") as StaffRole | "client_user";
    return this.invitations.issue({ userId, email: member.email, targetOrganizationId: organizationId, roleKey: role, auricOrgId: currentOrg() }, actorId);
  }

  // ── Shared ─────────────────────────────────────────────────────────────────

  private async invitePerson(input: { name: string; email: string; organizationId: string; role: StaffRole | "client_user" }, actorId: string) {
    const auricOrg = currentOrg();
    const exists = (await sql<{ id: string }>`select id from users where email_normalized = lower(${input.email})`.execute(systemDb())).rows[0];
    if (exists) throw Conflict("workspace.email_taken", "Someone with this email already has an account.");
    const user = await this.accounts.createPending({ email: input.email, displayName: input.name }, actorId);
    await runAsSystem(async () => {
      await this.orgs.addMember({ organizationId: input.organizationId, userId: user.id, actorId });
      await this.rbac.assignRole(user.id, input.role, actorId, input.organizationId);
    });
    const invite = await this.invitations.issue({ userId: user.id, email: user.email, targetOrganizationId: input.organizationId, roleKey: input.role, auricOrgId: auricOrg }, actorId);
    return { userId: user.id, email: user.email, role: input.role, invite };
  }

  private async requireMember(organizationId: string, userId: string) {
    const ok = (await this.members(organizationId, null)).some((m) => m.userId === userId);
    if (!ok) throw NotFound("workspace.user_not_found", "Person not found.");
  }

  /** People in an organization with their Workspace role, account status and whether an invitation is open. */
  private async members(organizationId: string, onlyRole: string | null) {
    {
      const r = await sql<MemberRow>`
        select m.user_id, u.email, u.display_name, u.status,
               (select r.key from user_roles ur join roles r on r.id = ur.role_id
                 where ur.user_id = m.user_id and ur.organization_id = m.organization_id
                   and r.key in ('workspace_admin', 'team_member', 'client_user')
                 order by case r.key when 'workspace_admin' then 0 else 1 end limit 1) as role,
               (select max(i.expires_at) from workspace_invitations i
                 where i.user_id = m.user_id and i.accepted_at is null and i.revoked_at is null) as invite_expires
          from organization_members m
          join users u on u.id = m.user_id
         where m.organization_id = ${organizationId}
         order by u.display_name nulls last, u.email`.execute(systemDb());
      return r.rows
        .filter((x) => !onlyRole || x.role === onlyRole)
        .map((x) => ({
          userId: x.user_id,
          name: x.display_name || x.email,
          email: x.email,
          status: x.status as "active" | "pending" | "disabled",
          role: x.role,
          inviteExpiresAt: x.invite_expires ? new Date(x.invite_expires).toISOString() : null,
        }));
    }
  }

  private async memberCounts(orgIds: string[]) {
    if (!orgIds.length) return new Map<string, number>();
    const r = await sql<{ organization_id: string; n: string }>`
      select m.organization_id, count(*) as n
        from organization_members m
       where m.organization_id = any(${orgIds})
         and exists (select 1 from user_roles ur join roles r on r.id = ur.role_id
                      where ur.user_id = m.user_id and ur.organization_id = m.organization_id and r.key = 'client_user')
       group by m.organization_id`.execute(systemDb());
    return new Map(r.rows.map((x) => [x.organization_id, Number(x.n)]));
  }
}
