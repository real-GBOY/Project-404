import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestingModule } from "@nestjs/testing";
import { sql } from "kysely";
import { mfmId } from "@mfm/mfm/shared/ids.js";
import { currentExecutor, unitOfWork } from "@core/kernel/db/db.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { MFM_PERMISSIONS } from "@mfm/mfm/permissions.js";
import { MFM_ROLES } from "@mfm/mfm/shared/roles.js";
import { asSystem, asUser, createMfmTestApp, hasTestDb, seedOrg, type SeededOrg } from "./helpers.js";

const suite = hasTestDb ? describe : describe.skip;

/**
 * Phase 1 proof that the MFM schema keeps tenants apart at the database level, running as the
 * real `auric_app` role (no BYPASSRLS), the way every request runs. Phase 2 adds the use cases.
 */
suite("mfm schema: tenancy, constraints and seed", () => {
  let app: TestingModule;
  let a: SeededOrg;
  let b: SeededOrg;

  const addTag = (org: SeededOrg, slug: string) =>
    asUser(org.ownerId, org.orgId, async () => {
      const id = mfmId("tag");
      await mfmDb().insertInto("mfm_tags").values({ id, organization_id: org.orgId, created_by: org.ownerId }).execute();
      await mfmDb().insertInto("mfm_tag_locales").values({ organization_id: org.orgId, tag_id: id, locale: "en", name: slug, slug }).execute();
      return id;
    });

  beforeAll(async () => {
    app = await createMfmTestApp();
    a = await seedOrg(app, "MFM");
    b = await seedOrg(app, "Another agency");
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it("seeds every MFM permission and the six business roles with their grants", async () => {
    const rows = await asSystem(() =>
      unitOfWork.transaction(() =>
        currentExecutor()
          .selectFrom("role_permissions as rp")
          .innerJoin("roles as r", "r.id", "rp.role_id")
          .innerJoin("permissions as p", "p.id", "rp.permission_id")
          .select(["r.key as role", "p.key as perm"])
          .execute(),
      ),
    );
    const grants = new Map<string, Set<string>>();
    for (const row of rows) (grants.get(row.role) ?? grants.set(row.role, new Set()).get(row.role)!).add(row.perm);
    for (const role of MFM_ROLES) expect([...(grants.get(role.key) ?? [])].sort()).toEqual([...new Set(role.permissionKeys)].sort());
    const owner = grants.get("mfm_owner")!;
    for (const p of MFM_PERMISSIONS) expect(owner.has(`${p.action}:${p.resource}`)).toBe(true);
    expect(grants.get("mfm_author")!.has("publish:mfm_article")).toBe(false);
  });

  it("an organization only ever sees its own rows", async () => {
    await addTag(a, "pr-circle");
    await addTag(b, "competitor-tag");
    const seenByA = await asUser(a.ownerId, a.orgId, () => mfmDb().selectFrom("mfm_tag_locales").select("slug").execute());
    const seenByB = await asUser(b.ownerId, b.orgId, () => mfmDb().selectFrom("mfm_tag_locales").select("slug").execute());
    expect(seenByA.map((r) => r.slug)).toEqual(["pr-circle"]);
    expect(seenByB.map((r) => r.slug)).toEqual(["competitor-tag"]);
  });

  it("rejects writing a row tagged with another organization (RLS WITH CHECK)", async () => {
    await expect(
      asUser(b.ownerId, b.orgId, () =>
        mfmDb().insertInto("mfm_tags").values({ id: mfmId("tag"), organization_id: a.orgId, created_by: b.ownerId }).execute(),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("rejects a child pointing at another tenant's parent (composite FK)", async () => {
    const tagOfA = await addTag(a, "media-night");
    // B inserts an article tag link referencing A's tag id under B's organization: the composite
    // (organization_id, tag_id) FK has no matching parent, so Postgres refuses it.
    await expect(
      asUser(b.ownerId, b.orgId, async () => {
        const article = mfmId("art");
        await mfmDb()
          .insertInto("mfm_articles")
          .values({ id: article, organization_id: b.orgId, internal_title: "x", author_id: b.ownerId, created_by: b.ownerId, updated_by: b.ownerId })
          .execute();
        await mfmDb().insertInto("mfm_article_tags").values({ organization_id: b.orgId, article_id: article, tag_id: tagOfA }).execute();
      }),
    ).rejects.toThrow(/foreign key/);
  });

  it("enforces workflow invariants in the database too", async () => {
    // A row cannot claim to be published without a frozen published revision.
    await expect(
      asUser(a.ownerId, a.orgId, () =>
        mfmDb()
          .insertInto("mfm_articles")
          .values({ id: mfmId("art"), organization_id: a.orgId, internal_title: "x", status: "published", published_at: new Date(), author_id: a.ownerId, created_by: a.ownerId, updated_by: a.ownerId })
          .execute(),
      ),
    ).rejects.toThrow(/mfm_articles_published_check/);
    // Unknown statuses and section types are refused.
    await expect(
      asUser(a.ownerId, a.orgId, () =>
        mfmDb()
          .insertInto("mfm_articles")
          .values({ id: mfmId("art"), organization_id: a.orgId, internal_title: "x", status: "live", author_id: a.ownerId, created_by: a.ownerId, updated_by: a.ownerId })
          .execute(),
      ),
    ).rejects.toThrow(/mfm_articles_status_check/);
  });

  it("accepts Arabic slugs and refuses malformed ones", async () => {
    await expect(addTag(a, "قمة-جيل-زد")).resolves.toBeTypeOf("string");
    await expect(addTag(a, "Bad Slug")).rejects.toThrow(/mfm_tag_locales_slug_check/);
  });

  it("keeps revision history append-only", async () => {
    await asUser(a.ownerId, a.orgId, async () => {
      const article = mfmId("art");
      await mfmDb()
        .insertInto("mfm_articles")
        .values({ id: article, organization_id: a.orgId, internal_title: "History", author_id: a.ownerId, created_by: a.ownerId, updated_by: a.ownerId })
        .execute();
      const rev = mfmId("arv");
      await mfmDb()
        .insertInto("mfm_article_revisions")
        .values({ id: rev, organization_id: a.orgId, article_id: article, number: 1, reason: "save", snapshot: JSON.stringify({ t: 1 }), editor_id: a.ownerId })
        .execute();
      await expect(sql`update mfm_article_revisions set reason = 'publish' where id = ${rev}`.execute(mfmDb())).rejects.toThrow(/append-only/);
    }).catch((e: unknown) => {
      // The failed UPDATE aborts the transaction; only the append-only error is acceptable here.
      if (!/append-only|current transaction is aborted/.test(String(e))) throw e;
    });
  });
});
