import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestingModule } from "@nestjs/testing";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { currentExecutor, readInTenant, unitOfWork } from "@core/kernel/db/db.js";
import { withContext } from "@core/kernel/logging/context.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { ArticlesService } from "@mfm/mfm/articles/application/articles-service.js";
import { PagesService } from "@mfm/mfm/pages/application/pages-service.js";
import { TaxonomyService } from "@mfm/mfm/taxonomy/application/taxonomy-service.js";
import { PublicRepository } from "@mfm/mfm/public-api/public-repository.js";
import { as, asSystem, createMfmTestApp, doc, get, hasTestDb, seedMember, seedOrg, type SeededOrg } from "@mfm/mfm/tests/helpers.js";

const suite = hasTestDb ? describe : describe.skip;

suite("public content API: published snapshots only", () => {
  let app: TestingModule & { http: NestFastifyApplication };
  let org: SeededOrg;
  let other: SeededOrg;
  let site: string;
  let otherSite: string;
  let author: string;
  let managing: string;
  const articles = () => get<ArticlesService>(app, ArticlesService);
  const pages = () => get<PagesService>(app, PagesService);
  const tax = () => get<TaxonomyService>(app, TaxonomyService);

  const call = (url: string, headers: Record<string, string> = {}) => app.http.getHttpAdapter().getInstance().inject({ method: "GET", url, headers });
  const json = async (url: string) => {
    const res = await call(url);
    return { status: res.statusCode, body: res.statusCode === 200 ? res.json() : res.json(), raw: res.body, headers: res.headers };
  };
  const slugOf = (orgId: string) => asSystem(async () => (await currentExecutor().selectFrom("organizations").select("slug").where("id", "=", orgId).executeTakeFirstOrThrow()).slug);

  const addMedia = (userId: string, o: SeededOrg) =>
    withContext({ userId, organizationId: o.orgId }, () =>
      unitOfWork.transaction(async () => {
        const n = Math.random().toString(36).slice(2, 10);
        const fileId = `file_pub${n}`;
        await mfmDb()
          .insertInto("files")
          .values({ id: fileId, organization_id: requireOrganizationId(), storage_key: `t/${n}`, driver: "local", original_name: "p.jpg", content_type: "image/jpeg", byte_size: "1000", checksum_sha256: "", owner_id: userId, visibility: "public", status: "stored" } as never)
          .execute();
        const id = `med_pub${n}`;
        await mfmDb()
          .insertInto("mfm_media")
          .values({ id, organization_id: requireOrganizationId(), file_id: fileId, kind: "image", mime_type: "image/jpeg", byte_size: "1000", width: 1200, height: 800, alt_en: "Panel", alt_ar: "لجنة", uploaded_by: userId })
          .execute();
        return id;
      }),
    );

  /** Draft → review → approved → published, the real workflow. */
  const publishArticle = async (id: string) => {
    await as(author, org, () => articles().transition(id, "submit", {}, author));
    await as(managing, org, () => articles().transition(id, "approve", {}, managing));
    return as(managing, org, () => articles().transition(id, "publish", {}, managing));
  };

  beforeAll(async () => {
    app = await createMfmTestApp({ http: true });
    org = await seedOrg(app, "MFM Public");
    other = await seedOrg(app, "Other Agency");
    author = await seedMember(app, org, "mfm_author");
    managing = await seedMember(app, org, "mfm_managing_editor");
    site = await slugOf(org.orgId);
    otherSite = await slugOf(other.orgId);
  }, 120_000);

  afterAll(async () => {
    await app?.http.close();
  });

  it("404s an unknown or malformed site", async () => {
    expect((await json("/api/public/mfm/no-such-site/articles")).status).toBe(404);
    expect((await json("/api/public/mfm/..%2Fadmin/articles")).status).toBe(404);
  });

  it("never serves drafts, and keeps serving the published snapshot while edits are unpublished", async () => {
    const cat = await as(managing, org, () => tax().createCategory({ locales: { en: { name: "Events" }, ar: { name: "فعاليات" } } }, managing));
    const tag = await as(managing, org, () => tax().createTag({ locales: { en: { name: "Gen Z" } } }, managing));
    const hero = await addMedia(managing, org);
    const draftOnly = await addMedia(managing, org);

    const a = await as(author, org, () =>
      articles().create(
        {
          internalTitle: "INTERNAL-ONLY working title",
          categoryId: cat.id,
          tagIds: [tag.id],
          featuredMediaId: hero,
          locales: { en: { title: "Summit recap", excerpt: "What we heard", body: doc("Published words.") }, ar: { title: "ملخص القمة", body: doc("كلمات منشورة") } },
        },
        author,
      ),
    );

    // Draft: invisible everywhere.
    expect((await json(`/api/public/mfm/${site}/articles?locale=en`)).body.items).toEqual([]);
    expect((await json(`/api/public/mfm/${site}/articles/summit-recap?locale=en`)).status).toBe(404);

    await publishArticle(a.id);

    const list = await json(`/api/public/mfm/${site}/articles?locale=en`);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({ title: "Summit recap", slug: "summit-recap", category: { slug: "events", name: "Events" }, tags: [{ slug: "gen-z", name: "Gen Z" }], alternates: { ar: "ملخص-القمة" } });
    expect(list.body.items[0].featuredImage).toMatchObject({ id: hero, alt: "Panel", width: 1200 });
    expect(list.body.items[0].featuredImage.url).toContain(`/api/public/mfm/${site}/media/${hero}`);

    const detail = await json(`/api/public/mfm/${site}/articles/summit-recap?locale=en`);
    expect(detail.body).toMatchObject({ title: "Summit recap", author: { name: "mfm_author" }, seo: { title: "Summit recap", description: "What we heard", robots: "index,follow" } });
    expect(JSON.stringify(detail.body.body)).toContain("Published words.");
    // Arabic, by its own slug, with alt text in Arabic.
    const ar = await json(`/api/public/mfm/${site}/articles/${encodeURIComponent("ملخص-القمة")}?locale=ar`);
    expect(ar.body).toMatchObject({ title: "ملخص القمة", alternates: { en: "summit-recap" }, category: { name: "فعاليات" } });
    expect(ar.body.featuredImage.alt).toBe("لجنة");

    // Nothing internal leaks: no internal title, workflow state, editor ids or emails.
    for (const raw of [list.raw, detail.raw, ar.raw]) {
      expect(raw).not.toContain("INTERNAL-ONLY");
      expect(raw).not.toContain("@mfm.test");
      expect(raw).not.toContain(author);
      expect(raw).not.toMatch(/"status"|"internalTitle"|"authorId"/);
    }

    // Edit the live article and add a draft-only image, without republishing: the site must not change.
    await as(managing, org, () => articles().update(a.id, { featuredMediaId: draftOnly, locales: { en: { title: "Summit recap", excerpt: "What we heard", body: doc("UNPUBLISHED edit.") } } }, managing));
    const still = await json(`/api/public/mfm/${site}/articles/summit-recap?locale=en`);
    expect(JSON.stringify(still.body)).toContain("Published words.");
    expect(still.raw).not.toContain("UNPUBLISHED");
    expect(still.body.featuredImage.id).toBe(hero);

    // Media: the published image is public; the one only the unpublished edit uses is not.
    const repo = get<PublicRepository>(app, PublicRepository);
    const pub = (id: string) => withContext({ organizationId: org.orgId }, () => readInTenant(() => repo.isPublicMedia(id)));
    expect(await pub(hero)).toBe(true);
    expect(await pub(draftOnly)).toBe(false);
    expect((await json(`/api/public/mfm/${site}/media/${draftOnly}`)).status).toBe(404);
    expect((await json(`/api/public/mfm/${site}/media/${"x".repeat(80)}`)).status).toBe(404);

    // Filters: by category / tag slug, and unknown ones are an empty list.
    expect((await json(`/api/public/mfm/${site}/articles?locale=en&category=events`)).body.total).toBe(1);
    expect((await json(`/api/public/mfm/${site}/articles?locale=en&tag=gen-z`)).body.total).toBe(1);
    expect((await json(`/api/public/mfm/${site}/articles?locale=en&category=nope`)).body).toMatchObject({ items: [], total: 0 });
    expect((await json(`/api/public/mfm/${site}/articles?locale=en&featured=true`)).body.total).toBe(0);
    // Topic counts come from live content.
    const cats = await json(`/api/public/mfm/${site}/categories?locale=en`);
    expect(cats.body.items).toEqual([expect.objectContaining({ slug: "events", articleCount: 1 })]);

    // Unpublish: gone from the site immediately.
    await as(managing, org, () => articles().transition(a.id, "unpublish", {}, managing));
    expect((await json(`/api/public/mfm/${site}/articles/summit-recap?locale=en`)).status).toBe(404);
    expect((await json(`/api/public/mfm/${site}/articles?locale=en`)).body.total).toBe(0);
    expect(await pub(hero)).toBe(false);
  });

  it("serves a published page's visible sections in the requested locale, never its draft", async () => {
    const page = await as(managing, org, () => pages().create({ key: "about", internalTitle: "About (internal)", locales: { en: { title: "About MFM" }, ar: { title: "عن إم إف إم" } } }, managing));
    await as(managing, org, () =>
      pages().putSections(
        page.id,
        {
          sections: [
            { type: "hero", content: { config: { ctaHref: "/contact" }, en: { title: "Integrated communications" }, ar: { title: "اتصالات متكاملة" } } },
            { type: "faq", visible: false, content: { config: {}, en: { items: [{ question: "Hidden?", answer: "Yes" }] }, ar: { items: [{ question: "مخفي؟", answer: "نعم" }] } } },
          ],
        },
        managing,
      ),
    );
    expect((await json(`/api/public/mfm/${site}/pages/about?locale=en`)).status).toBe(404);

    await as(managing, org, () => pages().transition(page.id, "publish", {}, managing));
    const en = await json(`/api/public/mfm/${site}/pages/about?locale=en`);
    expect(en.status).toBe(200);
    expect(en.body).toMatchObject({ key: "about", title: "About MFM", slug: "about-mfm" });
    expect(en.body.sections).toEqual([expect.objectContaining({ type: "hero", config: { ctaHref: "/contact" }, content: { title: "Integrated communications" } })]);
    expect(en.raw).not.toContain("Hidden?");
    expect(en.raw).not.toContain("About (internal)");
    // By slug as well as key, and in Arabic.
    expect((await json(`/api/public/mfm/${site}/pages/about-mfm?locale=en`)).body.key).toBe("about");
    const ar = await json(`/api/public/mfm/${site}/pages/about?locale=ar`);
    expect(ar.body.sections[0].content).toEqual({ title: "اتصالات متكاملة" });

    // Unpublished section edits stay off the site.
    await as(managing, org, () =>
      pages().putSections(page.id, { sections: [{ type: "hero", content: { config: {}, en: { title: "DRAFT hero" }, ar: { title: "مسودة" } } }] }, managing),
    );
    expect((await json(`/api/public/mfm/${site}/pages/about?locale=en`)).raw).not.toContain("DRAFT hero");

    const list = await json(`/api/public/mfm/${site}/pages?locale=en`);
    expect(list.body.items).toEqual([expect.objectContaining({ key: "about", slug: "about-mfm", alternates: { ar: "عن-إم-إف-إم" } })]);
  });

  it("isolates tenants: another site sees none of this content", async () => {
    expect((await json(`/api/public/mfm/${otherSite}/pages/about?locale=en`)).status).toBe(404);
    expect((await json(`/api/public/mfm/${otherSite}/pages?locale=en`)).body.items).toEqual([]);
    expect((await json(`/api/public/mfm/${otherSite}/categories?locale=en`)).body.items).toEqual([]);
  });

  it("lists indexable content in the sitemap and leaves noindex out", async () => {
    const a = await as(author, org, () => articles().create({ internalTitle: "Hidden from search", locales: { en: { title: "Private note", body: doc("x") } } }, author));
    // Robots is an SEO setting: only roles with manage:mfm_seo may change it.
    await as(managing, org, () => articles().update(a.id, { locales: { en: { title: "Private note", body: doc("x"), robots: "noindex,follow" } } }, managing));
    await publishArticle(a.id);
    const b = await as(author, org, () => articles().create({ internalTitle: "Indexed", locales: { en: { title: "Open note", body: doc("y") } } }, author));
    await publishArticle(b.id);
    const map = await json(`/api/public/mfm/${site}/sitemap`);
    const slugs = map.body.entries.map((e: { slug: string }) => e.slug);
    expect(slugs).toContain("open-note");
    expect(slugs).toContain("about-mfm");
    expect(slugs).not.toContain("private-note");
    // ...but the noindex article is still readable, with robots telling crawlers to skip it.
    expect((await json(`/api/public/mfm/${site}/articles/private-note?locale=en`)).body.seo.robots).toBe("noindex,follow");
  });

  it("is cacheable: ETag revalidation, CDN cache headers, open CORS without credentials", async () => {
    const first = await call(`/api/public/mfm/${site}/pages/about?locale=en`, { origin: "https://www.mfm-pr.com" });
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toContain("s-maxage=300");
    expect(first.headers["access-control-allow-origin"]).toBe("*");
    expect(first.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(first.headers["set-cookie"]).toBeUndefined();
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^"[\w-]+"$/);
    const again = await call(`/api/public/mfm/${site}/pages/about?locale=en`, { "if-none-match": etag });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe("");
    // Errors are cached only briefly, and bad input is a 400, not a 500.
    const miss = await call(`/api/public/mfm/${site}/pages/nope?locale=en`);
    expect(miss.statusCode).toBe(404);
    expect(miss.headers["cache-control"]).toContain("max-age=30");
    expect((await call(`/api/public/mfm/${site}/articles?locale=fr`)).statusCode).toBe(400);
    expect((await call(`/api/public/mfm/${site}/articles?pageSize=500`)).statusCode).toBe(400);
  });
  it("searches live articles by title, excerpt and body text, never drafts, with literal % and _", async () => {
    const live = await as(author, org, () =>
      articles().create({ internalTitle: "s1", locales: { en: { title: "Crisis communication playbook", excerpt: "When a story breaks", body: doc("Hold a press briefing within the hour.") } } }, author),
    );
    await publishArticle(live.id);
    await as(author, org, () => articles().create({ internalTitle: "s2", locales: { en: { title: "Crisis draft secret", body: doc("briefing") } } }, author));

    const byTitle = await json(`/api/public/mfm/${site}/search?q=crisis&locale=en`);
    expect(byTitle.status).toBe(200);
    expect(byTitle.body.items.map((i: { slug: string }) => i.slug)).toEqual(["crisis-communication-playbook"]);
    expect((await json(`/api/public/mfm/${site}/search?q=story%20breaks&locale=en`)).body.total).toBe(1);
    expect((await json(`/api/public/mfm/${site}/search?q=press%20BRIEFING&locale=en`)).body.total).toBe(1);
    // JSON structure words are not searchable text.
    expect((await json(`/api/public/mfm/${site}/search?q=paragraph&locale=en`)).body.total).toBe(0);
    // Wildcards are literal.
    expect((await json(`/api/public/mfm/${site}/search?q=%25%25&locale=en`)).body.total).toBe(0);
    expect((await json(`/api/public/mfm/${site}/search?q=__&locale=en`)).body.total).toBe(0);
    // The draft never appears; too-short queries are a 400.
    expect((await json(`/api/public/mfm/${site}/search?q=secret&locale=en`)).body.total).toBe(0);
    expect((await call(`/api/public/mfm/${site}/search?q=a&locale=en`)).statusCode).toBe(400);
    // Not published in Arabic → no Arabic results.
    expect((await json(`/api/public/mfm/${site}/search?q=crisis&locale=ar`)).body.total).toBe(0);
  });

  it("redirects an article's old slug to its current one after a re-publish (301)", async () => {
    const a = await as(author, org, () => articles().create({ internalTitle: "r1", locales: { en: { title: "Old headline", body: doc("Body") } } }, author));
    await publishArticle(a.id);
    expect((await json(`/api/public/mfm/${site}/articles/old-headline?locale=en`)).status).toBe(200);

    // Rename the slug in the working copy: until it is re-published, the old URL still serves.
    await as(managing, org, () => articles().update(a.id, { locales: { en: { title: "New headline", slug: "new-headline", body: doc("Body") } } }, managing));
    expect((await json(`/api/public/mfm/${site}/articles/old-headline?locale=en`)).status).toBe(200);
    expect((await json(`/api/public/mfm/${site}/articles/new-headline?locale=en`)).status).toBe(404);

    // Editing a live article sends its working copy back to draft; it goes through review again.
    // Re-publish: the new slug is live and the old one answers 301.
    await publishArticle(a.id);
    expect((await json(`/api/public/mfm/${site}/articles/new-headline?locale=en`)).status).toBe(200);
    const moved = await call(`/api/public/mfm/${site}/articles/old-headline?locale=en`);
    expect(moved.statusCode).toBe(301);
    expect(moved.headers.location).toBe(`/api/public/mfm/${site}/articles/new-headline?locale=en`);
    expect(moved.json()).toEqual({ movedTo: { locale: "en", slug: "new-headline" } });

    // Unpublished: the old slug no longer redirects anywhere.
    await as(managing, org, () => articles().transition(a.id, "unpublish", {}, managing));
    expect((await call(`/api/public/mfm/${site}/articles/old-headline?locale=en`)).statusCode).toBe(404);
  });
});

