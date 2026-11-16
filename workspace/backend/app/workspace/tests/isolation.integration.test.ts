import { beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { asApp, expectDbError, hasWorkspaceTestDb, prepareDatabase, withOwner } from "./db-harness.js";

/**
 * The database enforces who reaches what, independent of application code. Each check runs as the NOBYPASSRLS
 * application role with the tenant context Core's request pipeline sets.
 */
const AURIC = "org_auric";
const ACME = "org_acme";
const GLOBEX = "org_globex";

describe.skipIf(!hasWorkspaceTestDb)("workspace v2 database guarantees", () => {
  beforeAll(async () => {
    await prepareDatabase();
    await withOwner(async (c) => {
      for (const [id, settings] of [[AURIC, '{"workspaceKind":"internal"}'], [ACME, '{"workspaceKind":"client"}'], [GLOBEX, '{"workspaceKind":"client"}']]) {
        await c.query(`INSERT INTO organizations (id, name, slug, settings) VALUES ($1, $1, $1, $2::jsonb)`, [id, settings]);
      }
      for (const [id, status] of [["u_admin", "active"], ["u_team", "active"], ["u_idle", "active"], ["u_gone", "disabled"], ["u_acme", "active"], ["u_globex", "active"]]) {
        await c.query(`INSERT INTO users (id, email, email_normalized, password_hash, status) VALUES ($1, $1 || '@t.test', $1 || '@t.test', 'x', $2)`, [id, status]);
      }
      for (const [org, user] of [[AURIC, "u_admin"], [AURIC, "u_team"], [AURIC, "u_idle"], [AURIC, "u_gone"], [ACME, "u_acme"], [GLOBEX, "u_globex"]]) {
        await c.query(`INSERT INTO organization_members (id, organization_id, user_id) VALUES ($1, $2, $3)`, [`m_${org}_${user}`, org, user]);
      }
      await c.query(`INSERT INTO roles (id, key, name) VALUES ('r_admin', 'workspace_admin', 'Admin'), ('r_team', 'team_member', 'Team')`);
      await c.query(`INSERT INTO user_roles (user_id, role_id, organization_id) VALUES ('u_admin', 'r_admin', $1), ('u_team', 'r_team', $1), ('u_idle', 'r_team', $1), ('u_gone', 'r_admin', $1)`, [AURIC]);
      await c.query(`INSERT INTO workspace_projects (id, organization_id, name, slug, created_by) VALUES ('p_acme', $1, 'Acme', 'acme', 'u_admin'), ('p_globex', $2, 'Globex', 'globex', 'u_admin')`, [ACME, GLOBEX]);
      await c.query(`INSERT INTO workspace_project_members (id, organization_id, project_id, user_id, responsibility, added_by) VALUES ('a1', $1, 'p_acme', 'u_team', 'Dev', 'u_admin'), ('a2', $1, 'p_acme', 'u_gone', 'Dev', 'u_admin')`, [ACME]);
      await c.query(`INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id, published_at, published_by) VALUES ('up_pub', $1, 'p_acme', 'Live', 'b', 'u_team', now(), 'u_team')`, [ACME]);
      await c.query(`INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id) VALUES ('up_internal', $1, 'p_acme', 'Internal', 'b', 'u_team')`, [ACME]);
      await c.query(`INSERT INTO workspace_companies (id, organization_id, client_organization_id, name, created_by, notes) VALUES ('c_acme', $1, $2, 'Acme', 'u_admin', 'private')`, [AURIC, ACME]);
      await c.query(`INSERT INTO workspace_invitations (id, organization_id, user_id, target_organization_id, role_key, email, token_hash, expires_at, created_by) VALUES ('i1', $1, 'u_acme', $2, 'client_user', 'x', 'hash1', now() + interval '1 day', 'u_admin')`, [AURIC, ACME]);
    });
  }, 60_000);

  const ids = async (c: pg.Client, table: string) => (await c.query(`SELECT id FROM ${table} ORDER BY id`)).rows.map((r) => r.id as string);

  it("gives a client user only their company's projects", async () => {
    await asApp({ organizationId: ACME, userId: "u_acme" }, async (c) => expect(await ids(c, "workspace_projects")).toEqual(["p_acme"]));
    await asApp({ organizationId: GLOBEX, userId: "u_globex" }, async (c) => expect(await ids(c, "workspace_projects")).toEqual(["p_globex"]));
  });

  it("gives an admin, working from the AURIC organization, every company's projects", async () => {
    await asApp({ organizationId: AURIC, userId: "u_admin" }, async (c) => expect(await ids(c, "workspace_projects")).toEqual(["p_acme", "p_globex"]));
  });

  it("gives a team member only the projects they are assigned to, and nothing when unassigned", async () => {
    await asApp({ organizationId: AURIC, userId: "u_team" }, async (c) => expect(await ids(c, "workspace_projects")).toEqual(["p_acme"]));
    await asApp({ organizationId: AURIC, userId: "u_idle" }, async (c) => expect(await ids(c, "workspace_projects")).toEqual([]));
  });

  it("cuts off a deactivated account even if it still holds a role or an assignment", async () => {
    await asApp({ organizationId: AURIC, userId: "u_gone" }, async (c) => expect(await ids(c, "workspace_projects")).toEqual([]));
  });

  it("lets team members read but not change projects, and post updates only where assigned", async () => {
    await asApp({ organizationId: AURIC, userId: "u_team" }, async (c) => {
      const upd = await c.query(`UPDATE workspace_projects SET progress_pct = 99 WHERE id = 'p_acme'`);
      expect(upd.rowCount).toBe(0);
      await c.query(`INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id) VALUES ('up_new', $1, 'p_acme', 't', 'b', 'u_team')`, [ACME]);
      const err = await expectDbError(c, `INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id) VALUES ('up_bad', $1, 'p_globex', 't', 'b', 'u_team')`, [GLOBEX]);
      expect(err.code).toBe("42501");
      const forged = await expectDbError(c, `INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id) VALUES ('up_forge', $1, 'p_acme', 't', 'b', 'u_admin')`, [ACME]);
      expect(forged.code).toBe("42501");
    });
  });

  it("keeps internal updates away from clients, and shows them to staff", async () => {
    await asApp({ organizationId: ACME, userId: "u_acme" }, async (c) => expect(await ids(c, "workspace_updates")).toEqual(["up_pub"]));
    await asApp({ organizationId: AURIC, userId: "u_team" }, async (c) => expect(await ids(c, "workspace_updates")).toEqual(["up_internal", "up_pub"]));
  });

  it("never lets a client reach company records, private notes or invitations", async () => {
    await asApp({ organizationId: ACME, userId: "u_acme" }, async (c) => {
      expect(await ids(c, "workspace_companies")).toEqual([]);
      expect(await ids(c, "workspace_invitations")).toEqual([]);
    });
  });

  it("stops a client writing into another company", async () => {
    await asApp({ organizationId: GLOBEX, userId: "u_globex" }, async (c) => {
      const err = await expectDbError(c, `INSERT INTO workspace_projects (id, organization_id, name, slug, created_by) VALUES ('p_x', $1, 'x', 'x', 'u_globex')`, [ACME]);
      expect(err.code).toBe("42501");
    });
  });
});
