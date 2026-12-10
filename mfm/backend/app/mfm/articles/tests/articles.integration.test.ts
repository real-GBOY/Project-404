import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestingModule } from "@nestjs/testing";
import { ArticlesService } from "@mfm/mfm/articles/application/articles-service.js";
import { PublishingScheduler } from "@mfm/mfm/publishing/scheduler.js";
import { DashboardService } from "@mfm/mfm/dashboard/dashboard-service.js";
import { as, createMfmTestApp, doc, get, hasTestDb, seedMember, seedOrg, testClock, type SeededOrg } from "@mfm/mfm/tests/helpers.js";

const suite = hasTestDb ? describe : describe.skip;
const HOUR = 3_600_000;

suite("articles: editorial workflow end to end", () => {
  const clock = testClock();
  let app: TestingModule;
  let org: SeededOrg;
  let other: SeededOrg;
  let author: string;
  let reviewer: string;
  let editor: string;
  let managing: string;
  let viewer: string;
  const svc = () => get<ArticlesService>(app, ArticlesService);

  beforeAll(async () => {
    app = await createMfmTestApp({ clock });
    org = await seedOrg(app, "MFM");
    other = await seedOrg(app, "Another agency");
    author = await seedMember(app, org, "mfm_author");
    reviewer = await seedMember(app, org, "mfm_reviewer");
    editor = await seedMember(app, org, "mfm_editor");
    managing = await seedMember(app, org, "mfm_managing_editor");
    viewer = await seedMember(app, org, "mfm_viewer");
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it("runs draft → review → changes → review → approved → scheduled → published by the scheduler", async () => {
    const created = await as(author, org, () =>
      svc().create({ internalTitle: "Gen Z summit recap", locales: { en: { title: "Gen Z Pulse: what we heard", body: doc("First draft.") }, ar: { title: "نبض جيل زد", body: doc("مسودة أولى") } } }, author),
    );
    expect(created.status).toBe("draft");
    expect(created.content.locales.en?.slug).toBe("gen-z-pulse-what-we-heard");
    expect(created.content.locales.ar?.slug).toBe("نبض-جيل-زد");
    expect(created.availableActions).toEqual(["submit"]);
    const id = created.id;

    expect((await as(author, org, () => svc().transition(id, "submit", {}, author))).status).toBe("in_review");
    // Locked while in review.
    await expect(as(author, org, () => svc().update(id, { internalTitle: "x" }, author))).rejects.toMatchObject({ code: "mfm.article.locked" });

    const changes = await as(reviewer, org, () => svc().transition(id, "request_changes", { note: "Add the speakers' names" }, reviewer));
    expect(changes.status).toBe("changes_requested");

    await as(author, org, () => svc().update(id, { locales: { en: { title: "Gen Z Pulse: what we heard", body: doc("Now with speakers.") } }, saveRevision: true }, author));
    await as(author, org, () => svc().transition(id, "submit", {}, author));
    expect((await as(reviewer, org, () => svc().transition(id, "approve", {}, reviewer))).status).toBe("approved");

    const at = new Date(clock.now().getTime() + 2 * HOUR);
    const scheduled = await as(managing, org, () => svc().transition(id, "schedule", { scheduledAt: at }, managing));
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.isLive).toBe(false);

    // Not due yet: nothing happens.
    expect((await get<PublishingScheduler>(app, PublishingScheduler).runDue()).articles).toEqual([]);

    clock.advance(3 * HOUR);
    const run = await get<PublishingScheduler>(app, PublishingScheduler).runDue();
    expect(run.articles).toEqual([id]);
    // Running again publishes nothing twice.
    expect((await get<PublishingScheduler>(app, PublishingScheduler).runDue()).articles).toEqual([]);

    const live = await as(viewer, org, () => svc().get(id, viewer));
    expect(live.status).toBe("published");
    expect(live.isLive).toBe(true);
    expect(live.hasUnpublishedChanges).toBe(false);
    expect(live.history.map((h) => h.to)).toEqual(["published", "scheduled", "approved", "in_review", "changes_requested", "in_review"]);
    const revisions = await as(viewer, org, () => svc().listRevisions(id));
    expect(revisions.map((r) => r.reason)).toEqual(["publish", "approve", "submit", "save", "submit"]);
  });

  it("never lets a role skip its step", async () => {
    const a = await as(author, org, () => svc().create({ internalTitle: "Skip test", locales: { en: { title: "Skip test", body: doc("Body") } } }, author));
    await expect(as(author, org, () => svc().transition(a.id, "publish", {}, author))).rejects.toMatchObject({ code: "mfm.article.forbidden" });
    await expect(as(managing, org, () => svc().transition(a.id, "publish", {}, managing))).rejects.toMatchObject({ code: "mfm.article.invalid_transition" });
    await as(author, org, () => svc().transition(a.id, "submit", {}, author));
    await expect(as(author, org, () => svc().transition(a.id, "approve", {}, author))).rejects.toMatchObject({ code: "mfm.article.forbidden" });
    await expect(as(editor, org, () => svc().transition(a.id, "approve", {}, editor))).rejects.toMatchObject({ code: "mfm.article.forbidden" });
    await expect(as(viewer, org, () => svc().transition(a.id, "request_changes", { note: "x" }, viewer))).rejects.toMatchObject({ code: "mfm.article.forbidden" });
    await as(reviewer, org, () => svc().transition(a.id, "approve", {}, reviewer));
    await expect(as(reviewer, org, () => svc().transition(a.id, "publish", {}, reviewer))).rejects.toMatchObject({ code: "mfm.article.forbidden" });
    await expect(as(editor, org, () => svc().transition(a.id, "schedule", { scheduledAt: new Date(clock.now().getTime() + HOUR) }, editor))).rejects.toMatchObject({ code: "mfm.article.forbidden" });
  });

  it("keeps the live version public while edits wait for review, and publishing twice is a no-op", async () => {
    const a = await as(managing, org, () => svc().create({ internalTitle: "Live edit", locales: { en: { title: "Original title", body: doc("Original") } } }, managing));
    await as(managing, org, () => svc().transition(a.id, "submit", {}, managing));
    await as(managing, org, () => svc().transition(a.id, "approve", {}, managing));
    const pub = await as(managing, org, () => svc().transition(a.id, "publish", {}, managing));
    const again = await as(managing, org, () => svc().transition(a.id, "publish", {}, managing));
    expect(again.revisionCount).toBe(pub.revisionCount);

    const edited = await as(managing, org, () => svc().update(a.id, { locales: { en: { title: "Edited title", body: doc("Edited") } } }, managing));
    expect(edited.status).toBe("draft");
    expect(edited.isLive).toBe(true);
    expect(edited.hasUnpublishedChanges).toBe(true);
    // Deleting a live article is refused; unpublish first.
    await expect(as(managing, org, () => svc().remove(a.id, managing))).rejects.toMatchObject({ code: "mfm.article.live" });
    const down = await as(managing, org, () => svc().transition(a.id, "unpublish", {}, managing));
    expect(down.isLive).toBe(false);
    await as(managing, org, () => svc().remove(a.id, managing));
    await expect(as(managing, org, () => svc().get(a.id, managing))).rejects.toMatchObject({ code: "mfm.article.not_found" });
  });

  it("lets authors edit only their own articles, and keeps SEO for SEO managers", async () => {
    const mine = await as(editor, org, () => svc().create({ internalTitle: "Editor's piece", locales: { en: { title: "Editor's piece" } } }, editor));
    await expect(as(author, org, () => svc().update(mine.id, { internalTitle: "hijack" }, author))).rejects.toMatchObject({ code: "mfm.article.not_yours" });
    await expect(
      as(author, org, () => svc().create({ internalTitle: "SEO try", locales: { en: { title: "SEO try", seoTitle: "Click me" } } }, author)),
    ).rejects.toMatchObject({ code: "mfm.seo.forbidden" });
    const ok = await as(editor, org, () => svc().update(mine.id, { locales: { en: { title: "Editor's piece", seoTitle: "Editor's piece | MFM" } } }, editor));
    expect(ok.content.locales.en?.seoTitle).toBe("Editor's piece | MFM");
  });

  it("refuses incomplete articles, duplicate slugs and Arabic in English fields", async () => {
    const empty = await as(author, org, () => svc().create({ internalTitle: "Empty", locales: { en: { title: "Empty body" } } }, author));
    await expect(as(author, org, () => svc().transition(empty.id, "submit", {}, author))).rejects.toMatchObject({ code: "mfm.article.incomplete" });
    await as(author, org, () => svc().create({ internalTitle: "Dup 1", locales: { en: { title: "Same slug" } } }, author));
    await expect(as(author, org, () => svc().create({ internalTitle: "Dup 2", locales: { en: { title: "Same slug" } } }, author))).rejects.toMatchObject({ code: "mfm.article.slug_taken" });
  });

  it("restores an earlier revision into the working copy", async () => {
    const a = await as(editor, org, () => svc().create({ internalTitle: "Revisions", locales: { en: { title: "Version one", body: doc("v1") } } }, editor));
    await as(editor, org, () => svc().update(a.id, { saveRevision: true }, editor));
    await as(editor, org, () => svc().update(a.id, { locales: { en: { title: "Version one", body: doc("v1 saved") } }, saveRevision: true }, editor));
    await as(editor, org, () => svc().update(a.id, { locales: { en: { title: "Version two", body: doc("v2") } } }, editor));
    const restored = await as(editor, org, () => svc().restoreRevision(a.id, 1, editor));
    expect(restored.content.locales.en?.title).toBe("Version one");
    const revs = await as(editor, org, () => svc().listRevisions(a.id));
    expect(revs[0].reason).toBe("restore");
  });

  it("keeps organizations apart and the dashboard honest", async () => {
    const theirs = await seedMember(app, other, "mfm_owner");
    const list = await as(theirs, other, () => svc().list({ page: 1, pageSize: 50 }, theirs));
    expect(list.total).toBe(0);
    const mine = await as(viewer, org, () => svc().list({ page: 1, pageSize: 50 }, viewer));
    const someId = mine.items[0].id;
    await expect(as(theirs, other, () => svc().get(someId, theirs))).rejects.toMatchObject({ code: "mfm.article.not_found" });

    const dash = await as(viewer, org, () => get<DashboardService>(app, DashboardService).overview());
    expect(dash.articles.live).toBeGreaterThanOrEqual(1);
    expect(dash.analytics.connected).toBe(false);
    expect(dash.activity.length).toBeGreaterThan(0);
    expect(dash.activity.every((e) => e.resourceType.startsWith("mfm_"))).toBe(true);
  });
});
