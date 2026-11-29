import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestingModule } from "@nestjs/testing";
import { unitOfWork } from "@core/kernel/db/db.js";
import { withContext } from "@core/kernel/logging/context.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { ArticlesService } from "@mfm/mfm/articles/application/articles-service.js";
import { MediaService } from "@mfm/mfm/media/application/media-service.js";
import { PagesService } from "@mfm/mfm/pages/application/pages-service.js";
import { PublishingScheduler } from "@mfm/mfm/publishing/scheduler.js";
import { TaxonomyService } from "@mfm/mfm/taxonomy/application/taxonomy-service.js";
import { as, createMfmTestApp, doc, get, hasTestDb, seedMember, seedOrg, testClock, type SeededOrg } from "./helpers.js";

const suite = hasTestDb ? describe : describe.skip;

suite("pages, taxonomy and media", () => {
  const clock = testClock();
  let app: TestingModule;
  let org: SeededOrg;
  let editor: string;
  let managing: string;
  let author: string;
  const pages = () => get<PagesService>(app, PagesService);
  const tax = () => get<TaxonomyService>(app, TaxonomyService);
  const media = () => get<MediaService>(app, MediaService);
  const articles = () => get<ArticlesService>(app, ArticlesService);

  /** A stored Core file + library entry, as if uploaded (no object storage in tests). */
  const addMedia = (userId: string) =>
    withContext({ userId, organizationId: org.orgId }, () =>
      unitOfWork.transaction(async () => {
        const n = Math.random().toString(36).slice(2, 10);
        const fileId = `file_test${n}`;
        await mfmDb()
          .insertInto("files")
          .values({ id: fileId, organization_id: requireOrganizationId(), storage_key: `t/${n}`, driver: "local", original_name: "p.jpg", content_type: "image/jpeg", byte_size: "1000", checksum_sha256: "", owner_id: userId, visibility: "public", status: "stored" } as never)
          .execute();
        const id = `med_test${n}`;
        await mfmDb()
          .insertInto("mfm_media")
          .values({ id, organization_id: requireOrganizationId(), file_id: fileId, kind: "image", mime_type: "image/jpeg", byte_size: "1000", width: 1200, height: 800, uploaded_by: userId })
          .execute();
        return id;
      }),
    );

  beforeAll(async () => {
    app = await createMfmTestApp({ clock });
    org = await seedOrg(app, "MFM");
    editor = await seedMember(app, org, "mfm_editor");
    managing = await seedMember(app, org, "mfm_managing_editor");
    author = await seedMember(app, org, "mfm_author");
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it("composes a page from typed sections and publishes a frozen snapshot", async () => {
    const page = await as(managing, org, () => pages().create({ key: "home", internalTitle: "Home", locales: { en: { title: "MFM" }, ar: { title: "إم إف إم" } } }, managing));
    expect(page.content.locales.en?.slug).toBe("");

    // Drafts may be half-translated...
    await as(editor, org, () =>
      pages().putSections(page.id, { sections: [{ type: "hero", content: { config: { ctaHref: "/contact" }, en: { title: "Integrated communications", ctaLabel: "Talk to us" } } }] }, editor),
    );
    // ...but publishing needs every language the page has.
    await expect(as(managing, org, () => pages().transition(page.id, "publish", {}, managing))).rejects.toMatchObject({ code: "mfm.page.incomplete" });

    await as(editor, org, () =>
      pages().putSections(page.id, {
        sections: [
          { type: "hero", content: { config: { ctaHref: "/contact" }, en: { title: "Integrated communications" }, ar: { title: "اتصالات متكاملة" } } },
          { type: "statistics", content: { config: {}, en: { items: [{ value: "40+", label: "Years" }] }, ar: { items: [{ value: "+40", label: "عامًا" }] } } },
        ],
      }, editor),
    );
    const live = await as(managing, org, () => pages().transition(page.id, "publish", {}, managing));
    expect(live.status).toBe("published");
    expect(live.isLive).toBe(true);
    expect(live.hasUnpublishedChanges).toBe(false);

    // Publishing again without changes is a no-op.
    const again = await as(managing, org, () => pages().transition(page.id, "publish", {}, managing));
    expect(again.revisionCount).toBe(live.revisionCount);

    // Edits stay off the site until re-published.
    const edited = await as(editor, org, () => pages().putSections(page.id, { sections: [{ type: "cta", content: { config: { href: "/contact" }, en: { title: "Brief us", label: "Start" }, ar: { title: "تواصل", label: "ابدأ" } } }] }, editor));
    expect(edited.hasUnpublishedChanges).toBe(true);
    expect(edited.status).toBe("published");
  });

  it("refuses unsafe sections and lets only publishers publish", async () => {
    const p = await as(managing, org, () => pages().create({ key: "about", internalTitle: "About", locales: { en: { title: "About MFM" } } }, managing));
    expect(p.content.locales.en?.slug).toBe("about-mfm");
    await expect(
      as(editor, org, () => pages().putSections(p.id, { sections: [{ type: "cta", content: { config: { href: "javascript:alert(1)" }, en: { title: "x", label: "y" } } }] }, editor)),
    ).rejects.toMatchObject({ code: "mfm.page.invalid_section" });
    await expect(as(editor, org, () => pages().transition(p.id, "publish", {}, editor))).rejects.toMatchObject({ code: "mfm.page.forbidden" });
  });

  it("publishes scheduled pages through the scheduler", async () => {
    const p = await as(managing, org, () => pages().create({ key: "pr-circle", internalTitle: "PR Circle", locales: { en: { title: "PR Circle" } } }, managing));
    await as(managing, org, () => pages().transition(p.id, "schedule", { scheduledAt: new Date(clock.now().getTime() + 60_000) }, managing));
    await expect(as(editor, org, () => pages().update(p.id, { internalTitle: "x" }, editor))).rejects.toMatchObject({ code: "mfm.page.locked" });
    clock.advance(120_000);
    const run = await get<PublishingScheduler>(app, PublishingScheduler).runDue();
    expect(run.pages).toContain(p.id);
    expect((await as(managing, org, () => pages().get(p.id, managing))).isLive).toBe(true);
  });

  it("manages localized categories and tags with unique slugs", async () => {
    const cat = await as(editor, org, () => tax().createCategory({ locales: { en: { name: "Public Relations" }, ar: { name: "العلاقات العامة" } } }, editor));
    expect(cat.locales.en?.slug).toBe("public-relations");
    expect(cat.locales.ar?.slug).toBe("العلاقات-العامة");
    await expect(as(editor, org, () => tax().createCategory({ locales: { en: { name: "Public relations!" } } }, editor))).rejects.toMatchObject({ code: "mfm.category.slug_taken" });
    const tag = await as(editor, org, () => tax().createTag({ locales: { en: { name: "Gen Z" } } }, editor));

    const a = await as(editor, org, () => articles().create({ internalTitle: "Tagged", categoryId: cat.id, tagIds: [tag.id], locales: { en: { title: "Tagged article" } } }, editor));
    expect(a.content.tagIds).toEqual([tag.id]);
    await expect(as(editor, org, () => tax().deleteCategory(cat.id, editor))).rejects.toMatchObject({ code: "mfm.category.in_use" });
    await as(editor, org, () => tax().deleteTag(tag.id, editor));
    expect((await as(editor, org, () => articles().get(a.id, editor))).content.tagIds).toEqual([]);
  });

  it("blocks deleting media that is still used, and tracks where it is used", async () => {
    const img = await addMedia(editor);
    const a = await as(editor, org, () => articles().create({ internalTitle: "With image", featuredMediaId: img, locales: { en: { title: "With image", body: doc("Hello") } } }, editor));
    expect((await as(editor, org, () => media().usages(img))).map((u) => u.ownerType)).toEqual(["article"]);
    await expect(as(managing, org, () => media().remove(img, managing))).rejects.toMatchObject({ code: "mfm.media.in_use" });
    await as(editor, org, () => articles().update(a.id, { featuredMediaId: null }, editor));
    expect(await as(editor, org, () => media().usages(img))).toEqual([]);
    const listed = await as(editor, org, () => media().list({ unused: "true", page: 1, pageSize: 20 }));
    expect(listed.items.map((m) => m.id)).toContain(img);
  });

  it("points locally stored media at MFM's own content route (Core's local URL has no route)", async () => {
    const img = await addMedia(editor);
    expect(await as(editor, org, () => media().url(img))).toEqual({ url: `/api/mfm/media/${img}/content` });
  });

  it("rejects references to media that does not exist", async () => {
    await expect(
      as(author, org, () => articles().create({ internalTitle: "Ghost image", featuredMediaId: "med_doesnotexist", locales: { en: { title: "Ghost image" } } }, author)),
    ).rejects.toMatchObject({ code: "mfm.media.not_found" });
  });
});
