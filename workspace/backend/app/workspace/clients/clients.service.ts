import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { NotFound, ValidationError } from "@core/kernel/errors.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";
import { AccountsService } from "./accounts.service.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { WORKSPACE_ROLES } from "../shared/roles.js";
import type { Principal } from "@core/http/principal.js";
import { ClientScope } from "../shared/client-scope.service.js";
import { camel, camelAll, currentOrg } from "../shared/support.js";

const CLIENT_ROLES = WORKSPACE_ROLES.filter((r) => r.audience === "client").map((r) => r.key);
const INTERNAL_ROLES = WORKSPACE_ROLES.filter((r) => r.audience === "internal").map((r) => r.key);

export interface CreateClientInput {
  name: string;
  slug?: string;
  accountManagerId?: string;
}

/** The client registry (AURIC's side). Each client is its own Core organization; this row is AURIC's record of it. */
@Injectable()
export class ClientsService {
  constructor(
    private readonly orgs: OrganizationService,
    private readonly rbac: RbacService,
    private readonly accounts: AccountsService,
    private readonly scope: ClientScope,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /** Is the user AURIC staff (a member of the internal organization)? */
  async isStaffUser(userId: string): Promise<boolean> {
    const r = await sql<{ v: boolean }>`select workspace_is_staff(${userId}) as v`.execute(currentExecutor());
    return r.rows[0]?.v === true;
  }

  /** What the signed-in person is looking at: the internal AURIC organization or a client's, and whether they are staff. */
  async context(userId: string) {
    const org = currentOrg();
    const row = await runAsSystem(async () => {
      const r = await sql<{ name: string; kind: string | null; staff: boolean }>`
        select o.name, o.settings ->> 'workspaceKind' as kind, workspace_is_staff(${userId}) as staff
          from organizations o where o.id = ${org}`.execute(currentExecutor());
      return r.rows[0];
    });
    if (!row) throw NotFound("workspace.org_not_found", "Organization not found.");
    return { organizationId: org, organizationName: row.name, kind: row.kind === "internal" ? "internal" : "client", isStaff: row.staff };
  }

  /** Create an AURIC staff account and give it an internal role in the internal organization. */
  async addStaff(input: { email: string; password: string; displayName?: string; role: string }, actorId: string) {
    if (!INTERNAL_ROLES.includes(input.role)) {
      throw ValidationError("workspace.role_audience", "Staff can only hold internal roles.");
    }
    const here = await this.context(actorId);
    if (here.kind !== "internal") {
      throw ValidationError("workspace.not_internal", "Staff accounts are created from the AURIC workspace.");
    }
    const user = await this.accounts.provision(
      { email: input.email, password: input.password, ...(input.displayName ? { displayName: input.displayName } : {}) },
      actorId,
    );
    await this.grantAccess(here.organizationId, user.id, input.role, actorId);
    await this.uow.transaction(() =>
      this.audit.record({ actorId, action: "workspace.staff.added", resourceType: "user", resourceId: user.id, after: { role: input.role } }),
    );
    return { userId: user.id, email: user.email, role: input.role };
  }

  /** People with access to the current organization and their Workspace roles (for assigning a project team). */
  async organizationMembers() {
    const org = currentOrg();
    return runAsSystem(async () => {
      const rows = await sql<{ user_id: string; email: string; display_name: string | null; staff: boolean; roles: string[] }>`
        select m.user_id, u.email, u.display_name, workspace_is_staff(m.user_id) as staff,
               coalesce(array_agg(r.key) filter (where r.key = any(${WORKSPACE_ROLES.map((x) => x.key)})), '{}') as roles
          from organization_members m
          join users u on u.id = m.user_id
          left join user_roles ur on ur.user_id = m.user_id and ur.organization_id = m.organization_id
          left join roles r on r.id = ur.role_id
         where m.organization_id = ${org}
         group by m.user_id, u.email, u.display_name
         order by u.email`.execute(currentExecutor());
      return rows.rows.map((r) => ({ userId: r.user_id, email: r.email, displayName: r.display_name ?? r.email, kind: r.staff ? "staff" : "client", roles: r.roles }));
    });
  }

  async list(p: Principal) {
    const visible = await this.scope.visible(p);
    const rows = await readInTenant(() =>
      workspaceDb().selectFrom("workspace_clients").selectAll().orderBy("name").execute(),
    );
    return camelAll(rows.filter((r) => !visible || visible.has(r.client_organization_id)));
  }

  /** One client, only if the caller may see it (administrators: any; others: clients they were given access to). */
  async getVisible(id: string, p: Principal) {
    const client = await this.get(id);
    const visible = await this.scope.visible(p);
    if (visible && !visible.has(client.clientOrganizationId as string)) {
      throw NotFound("workspace.client_not_found", "Client not found.");
    }
    return client;
  }

  async get(id: string) {
    const row = await readInTenant(() =>
      workspaceDb().selectFrom("workspace_clients").selectAll().where("id", "=", id).executeTakeFirst(),
    );
    if (!row) throw NotFound("workspace.client_not_found", "Client not found.");
    return camel(row);
  }

  /** Onboard a client: create its organization, register it, and give the account manager explicit access. */
  async create(input: CreateClientInput, actorId: string) {
    const managerId = input.accountManagerId ?? actorId;
    if (!(await this.isStaffUser(managerId))) {
      throw ValidationError("workspace.manager_not_staff", "The account manager must be AURIC staff.");
    }
    const auricOrg = currentOrg();

    // 1. The client's tenant. No `createdBy`: staff get access by explicit assignment below, not by creating it.
    const clientOrg = await this.orgs.createOrganization({
      name: input.name,
      ...(input.slug ? { slug: input.slug } : {}),
      settings: { workspaceKind: "client" },
    });

    // 2. AURIC's registry row (AURIC tenant, the caller's own context).
    const row = await this.uow.transaction(async () => {
      const created = await workspaceDb()
        .insertInto("workspace_clients")
        .values({
          id: workspaceId("wcl"),
          organization_id: auricOrg,
          client_organization_id: clientOrg.id,
          name: input.name,
          account_manager_id: managerId,
          created_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({
        actorId,
        action: "workspace.client.created",
        resourceType: "workspace_client",
        resourceId: created.id,
        after: { name: input.name, clientOrganizationId: clientOrg.id, accountManagerId: managerId },
      });
      return created;
    });

    // 3. Explicit staff access to the new client organization: the account manager as project manager.
    await this.grantAccess(clientOrg.id, managerId, "project_manager", actorId);
    return camel(row);
  }

  async update(id: string, patch: { name?: string; status?: "active" | "paused" | "archived"; accountManagerId?: string }, actorId: string) {
    if (patch.accountManagerId && !(await this.isStaffUser(patch.accountManagerId))) {
      throw ValidationError("workspace.manager_not_staff", "The account manager must be AURIC staff.");
    }
    return this.uow.transaction(async () => {
      const before = await workspaceDb().selectFrom("workspace_clients").selectAll().where("id", "=", id).executeTakeFirst();
      if (!before) throw NotFound("workspace.client_not_found", "Client not found.");
      const after = await workspaceDb()
        .updateTable("workspace_clients")
        .set({
          ...(patch.name ? { name: patch.name } : {}),
          ...(patch.status ? { status: patch.status } : {}),
          ...(patch.accountManagerId ? { account_manager_id: patch.accountManagerId } : {}),
        })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({
        actorId,
        action: "workspace.client.updated",
        resourceType: "workspace_client",
        resourceId: id,
        before,
        after,
      });
      return camel(after);
    });
  }

  /**
   * Give a person access to a client organization with one workspace role. Staff only ever receive internal
   * roles, client contacts only client roles: the two audiences never mix.
   */
  async addMember(
    clientId: string,
    input: { userId?: string; email?: string; password?: string; displayName?: string; role: string },
    actorId: string,
  ) {
    const client = await this.get(clientId);
    const clientOrgId = client.clientOrganizationId as string;

    let userId = input.userId;
    if (!userId) {
      if (!input.email || !input.password) {
        throw ValidationError("workspace.member_identity", "Provide an existing userId, or an email and initial password.");
      }
      const user = await this.accounts.provision(
        { email: input.email, password: input.password, ...(input.displayName ? { displayName: input.displayName } : {}) },
        actorId,
      );
      userId = user.id;
    }

    const staff = await this.isStaffUser(userId);
    if (staff && !INTERNAL_ROLES.includes(input.role)) {
      throw ValidationError("workspace.role_audience", "AURIC staff can only hold internal roles in a client organization.");
    }
    if (!staff && !CLIENT_ROLES.includes(input.role)) {
      throw ValidationError("workspace.role_audience", "Client contacts can only hold client roles.");
    }

    await this.grantAccess(clientOrgId, userId, input.role, actorId);
    await this.uow.transaction(() =>
      this.audit.record({
        actorId,
        action: "workspace.client.member_added",
        resourceType: "workspace_client",
        resourceId: clientId,
        after: { userId, role: input.role },
      }),
    );
    return { userId, clientId, role: input.role };
  }

  async listMembers(clientId: string, p: Principal) {
    const client = await this.getVisible(clientId, p);
    const clientOrgId = client.clientOrganizationId as string;
    return runAsSystem(async () => {
      const rows = await sql<{ user_id: string; email: string; display_name: string | null; role_key: string | null }>`
        select m.user_id, u.email, u.display_name, r.key as role_key
          from organization_members m
          join users u on u.id = m.user_id
          left join user_roles ur on ur.user_id = m.user_id and ur.organization_id = m.organization_id
          left join roles r on r.id = ur.role_id and r.key = any(${WORKSPACE_ROLES.map((x) => x.key)})
         where m.organization_id = ${clientOrgId}
         order by u.email`.execute(currentExecutor());
      return rows.rows.map(camel);
    });
  }

  async removeMember(clientId: string, userId: string, actorId: string) {
    const client = await this.get(clientId);
    const clientOrgId = client.clientOrganizationId as string;
    await runAsSystem(async () => {
      for (const r of WORKSPACE_ROLES) {
        await this.rbac.removeRole(userId, r.key, clientOrgId).catch(() => undefined);
      }
      await this.orgs.removeMember(clientOrgId, userId, actorId);
    });
  }

  private async grantAccess(clientOrgId: string, userId: string, role: string, actorId: string): Promise<void> {
    await runAsSystem(async () => {
      try {
        await this.orgs.addMember({ organizationId: clientOrgId, userId, actorId });
      } catch (err) {
        if ((err as { code?: string }).code !== "organizations.already_member") throw err;
      }
      await this.rbac.assignRole(userId, role, actorId, clientOrgId);
    });
  }
}

