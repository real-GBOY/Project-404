import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  APP_URL,
  asApp,
  expectDbError,
  hasWorkspaceTestDb,
  prepareDatabase,
  withOwner,
} from "./db-harness.js";

/**
 * Proves the database enforces Workspace's isolation and workflow rules, independent of application code:
 * run as the NOBYPASSRLS application role with Core's tenant context, exactly as a request would.
 */
const AURIC = "org_auric";
const ACME = "org_acme";
const GLOBEX = "org_globex";
const STAFF = "u_staff";
const ACME_USER = "u_acme";
const GLOBEX_USER = "u_globex";

const insertProject = (org: string, id: string) =>
  `INSERT INTO workspace_projects (id, organization_id, name, slug, owner_user_id, created_by)
   VALUES ('${id}', '${org}', 'P ${id}', '${id}', '${STAFF}', '${STAFF}')`;

describe.skipIf(!hasWorkspaceTestDb)("workspace database guarantees", () => {
  beforeAll(async () => {
    await prepareDatabase();
    await withOwner(async (c) => {
      for (const [id, name, settings] of [
        [AURIC, "AURIC", '{"workspaceKind":"internal"}'],
        [ACME, "Acme", "{}"],
        [GLOBEX, "Globex", "{}"],
      ]) {
        await c.query(`INSERT INTO organizations (id, name, slug, settings) VALUES ($1,$2,$1,$3::jsonb)`, [
          id,
          name,
          settings,
        ]);
      }
      for (const [id, email] of [
        [STAFF, "staff@auric.test"],
        [ACME_USER, "a@acme.test"],
        [GLOBEX_USER, "g@globex.test"],
      ]) {
        await c.query(
          `INSERT INTO users (id, email, email_normalized, password_hash, status) VALUES ($1,$2::text,$2::text,'x','active')`,
          [id, email],
        );
      }
      for (const [org, user] of [
        [AURIC, STAFF],
        [ACME, STAFF],
        [GLOBEX, STAFF],
        [ACME, ACME_USER],
        [GLOBEX, GLOBEX_USER],
      ]) {
        await c.query(
          `INSERT INTO organization_members (id, organization_id, user_id) VALUES ($1,$2,$3)`,
          [`m_${org}_${user}`, org, user],
        );
      }
      await c.query(insertProject(ACME, "acme_p1"));
      await c.query(insertProject(GLOBEX, "globex_p1"));

      // Mixed content inside Acme: published + draft updates, published + draft deliverables, tasks, activity.
      await c.query(`INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id, published_at, published_by)
        VALUES ('upd_pub','${ACME}','acme_p1','Live','b','${STAFF}', now(), '${STAFF}')`);
      await c.query(`INSERT INTO workspace_updates (id, organization_id, project_id, title, body, author_id)
        VALUES ('upd_draft','${ACME}','acme_p1','Draft','b','${STAFF}')`);
      await c.query(`INSERT INTO workspace_deliverables (id, organization_id, project_id, title, status, published_at, published_by, created_by)
        VALUES ('del_pub','${ACME}','acme_p1','Shown','awaiting', now(), '${STAFF}', '${STAFF}')`);
      await c.query(`INSERT INTO workspace_deliverables (id, organization_id, project_id, title, created_by)
        VALUES ('del_draft','${ACME}','acme_p1','Hidden','${STAFF}')`);
      await c.query(`INSERT INTO workspace_deliverable_versions (id, organization_id, deliverable_id, version, external_url, created_by)
        VALUES ('ver_draft','${ACME}','del_draft',1,'https://x.test/a','${STAFF}')`);
      await c.query(`INSERT INTO workspace_tasks (id, organization_id, project_id, title, client_visible, created_by)
        VALUES ('t_open','${ACME}','acme_p1','Shown task', true, '${STAFF}'), ('t_internal','${ACME}','acme_p1','Internal task', false, '${STAFF}')`);
      await c.query(`INSERT INTO workspace_activity (id, organization_id, project_id, actor_id, kind, text, client_visible)
        VALUES ('a_open','${ACME}','acme_p1','${STAFF}','note','shown', true), ('a_internal','${ACME}','acme_p1','${STAFF}','note','hidden', false)`);

      // Internal data in the AURIC org.
      await c.query(`INSERT INTO workspace_clients (id, organization_id, client_organization_id, name, account_manager_id, created_by)
        VALUES ('wc_acme','${AURIC}','${ACME}','Acme','${STAFF}','${STAFF}')`);
      await c.query(`INSERT INTO workspace_internal_notes (id, organization_id, client_organization_id, subject_type, subject_id, body, author_id)
        VALUES ('n1','${AURIC}','${ACME}','client','${ACME}','Pays late','${STAFF}')`);
      await c.query(`INSERT INTO workspace_project_directory (id, organization_id, client_organization_id, client_name, project_id, project_name, status, owner_user_id)
        VALUES ('d1','${AURIC}','${ACME}','Acme','acme_p1','P','on-track','${STAFF}')`);
    });
  }, 60_000);

  afterAll(() => undefined);

  const ids = async (c: import("pg").Client, table: string) =>
    (await c.query(`SELECT id FROM ${table} ORDER BY id`)).rows.map((r) => r.id as string);

  describe("tenant isolation", () => {
    it("shows a client only its own organization's projects", async () => {
      await asApp({ organizationId: ACME, userId: ACME_USER }, async (c) => {
        expect(await ids(c, "workspace_projects")).toEqual(["acme_p1"]);
      });
      await asApp({ organizationId: GLOBEX, userId: GLOBEX_USER }, async (c) => {
        expect(await ids(c, "workspace_projects")).toEqual(["globex_p1"]);
      });
    });

    it("shows nothing without a tenant context", async () => {
      await asApp({}, async (c) => {
        expect(await ids(c, "workspace_projects")).toEqual([]);
      });
    });

    it("refuses writes into another organization", async () => {
      await asApp({ organizationId: GLOBEX, userId: GLOBEX_USER }, async (c) => {
        const err = await expectDbError(c, insertProject(ACME, "sneaky"));
        expect(err.code).toBe("42501"); // row-level security violation
      });
    });

    it("cannot update or delete another organization's rows", async () => {
      await asApp({ organizationId: GLOBEX, userId: GLOBEX_USER }, async (c) => {
        const upd = await c.query(`UPDATE workspace_projects SET name = 'owned' WHERE id = 'acme_p1'`);
        const del = await c.query(`DELETE FROM workspace_projects WHERE id = 'acme_p1'`);
        expect(upd.rowCount).toBe(0);
        expect(del.rowCount).toBe(0);
      });
    });

    it("lets staff see a client only while their session is scoped to that client", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        expect(await ids(c, "workspace_projects")).toEqual(["acme_p1"]);
      });
      await asApp({ organizationId: GLOBEX, userId: STAFF }, async (c) => {
        expect(await ids(c, "workspace_projects")).toEqual(["globex_p1"]);
      });
    });
  });

  describe("internal data stays internal", () => {
    it("hides clients, notes and the directory from every client session", async () => {
      for (const [org, user] of [
        [ACME, ACME_USER],
        [GLOBEX, GLOBEX_USER],
        [ACME, STAFF], // even staff, when working inside a client organization
      ]) {
        await asApp({ organizationId: org!, userId: user! }, async (c) => {
          expect(await ids(c, "workspace_clients")).toEqual([]);
          expect(await ids(c, "workspace_internal_notes")).toEqual([]);
          expect(await ids(c, "workspace_project_directory")).toEqual([]);
        });
      }
    });

    it("shows them to staff working in the AURIC organization", async () => {
      await asApp({ organizationId: AURIC, userId: STAFF }, async (c) => {
        expect(await ids(c, "workspace_clients")).toEqual(["wc_acme"]);
        expect(await ids(c, "workspace_internal_notes")).toEqual(["n1"]);
        expect(await ids(c, "workspace_project_directory")).toEqual(["d1"]);
      });
    });

    it("refuses to store internal rows in a client organization", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        const err = await expectDbError(
          c,
          `INSERT INTO workspace_internal_notes (id, organization_id, client_organization_id, subject_type, subject_id, body, author_id)
           VALUES ('n_bad','${ACME}','${ACME}','client','x','leak','${STAFF}')`,
        );
        expect(["23514", "42501"]).toContain(err.code);
      });
    });
  });

  describe("client-facing visibility", () => {
    it("hides unpublished updates and deliverables from clients, shows them to staff", async () => {
      await asApp({ organizationId: ACME, userId: ACME_USER }, async (c) => {
        expect(await ids(c, "workspace_updates")).toEqual(["upd_pub"]);
        expect(await ids(c, "workspace_deliverables")).toEqual(["del_pub"]);
      });
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        expect(await ids(c, "workspace_updates")).toEqual(["upd_draft", "upd_pub"]);
        expect(await ids(c, "workspace_deliverables")).toEqual(["del_draft", "del_pub"]);
      });
    });

    it("hides versions of unpublished deliverables from clients", async () => {
      await asApp({ organizationId: ACME, userId: ACME_USER }, async (c) => {
        expect(await ids(c, "workspace_deliverable_versions")).toEqual([]);
      });
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        expect(await ids(c, "workspace_deliverable_versions")).toEqual(["ver_draft"]);
      });
    });

    it("hides internal-only tasks and activity from clients", async () => {
      await asApp({ organizationId: ACME, userId: ACME_USER }, async (c) => {
        expect(await ids(c, "workspace_tasks")).toEqual(["t_open"]);
        expect(await ids(c, "workspace_activity")).toEqual(["a_open"]);
      });
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        expect(await ids(c, "workspace_tasks")).toEqual(["t_internal", "t_open"]);
        expect(await ids(c, "workspace_activity")).toEqual(["a_internal", "a_open"]);
      });
    });
  });

  describe("workflow constraints", () => {
    const request = (extra: string) =>
      `INSERT INTO workspace_requests (id, organization_id, project_id, type, title, requested_by, ${extra.split("|")[0]})
       VALUES ('r_${Math.random().toString(36).slice(2, 8)}','${ACME}','acme_p1','new_task','T','${ACME_USER}', ${extra.split("|")[1]})`;

    it("blocks out-of-scope work from becoming committed before approval", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        const err = await expectDbError(
          c,
          request(`status, scope_impact, approval_state|'in_progress','confirmed','pending'`),
        );
        expect(err.constraint).toBe("workspace_requests_committed_needs_approval_check");
      });
    });

    it("allows committed work once approved, with the approver recorded", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        await c.query(
          request(
            `status, scope_impact, approval_state, approved_by, approved_at|'in_progress','confirmed','approved','${STAFF}', now()`,
          ),
        );
      });
    });

    it("requires every approval or refusal to be attributed", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        const err = await expectDbError(
          c,
          request(`scope_impact, approval_state|'confirmed','approved'`),
        );
        expect(err.constraint).toBe("workspace_requests_decision_attributed_check");
      });
    });

    it("keeps 'no scope impact' and 'approval not required' in lock-step", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        const err = await expectDbError(c, request(`scope_impact, approval_state|'none','pending'`));
        expect(err.constraint).toBe("workspace_requests_scope_approval_check");
      });
    });

    it("requires a comment when changes are requested on a deliverable", async () => {
      await asApp({ organizationId: ACME, userId: ACME_USER }, async (c) => {
        const err = await expectDbError(
          c,
          `INSERT INTO workspace_deliverable_decisions (id, organization_id, deliverable_id, version, decision, comment, decided_by)
           VALUES ('dd1','${ACME}','del_pub',1,'changes_requested','  ','${ACME_USER}')`,
        );
        expect(err.constraint).toBe("workspace_deliverable_decisions_comment_check");
      });
    });

    it("prevents a draft deliverable from being marked approved, and an update from publishing anonymously", async () => {
      await asApp({ organizationId: ACME, userId: STAFF }, async (c) => {
        const e1 = await expectDbError(c, `UPDATE workspace_deliverables SET status = 'approved' WHERE id = 'del_draft'`);
        expect(e1.constraint).toBe("workspace_deliverables_published_check");
        const e2 = await expectDbError(c, `UPDATE workspace_updates SET published_at = now() WHERE id = 'upd_draft'`);
        expect(e2.constraint).toBe("workspace_updates_published_by_check");
      });
    });
  });

  it("runs as a role without RLS bypass", async () => {
    await asApp({}, async (c) => {
      const r = await c.query(`SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user`);
      expect(r.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false });
    });
    expect(APP_URL).toContain("auric_workspace_test");
  });
});
