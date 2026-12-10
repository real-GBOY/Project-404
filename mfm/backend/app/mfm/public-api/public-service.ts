import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { IFileStorage } from "@core/contracts/index.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { NotFound } from "@core/kernel/errors.js";
import { withContext } from "@core/kernel/logging/context.js";
import { FILE_STORAGE } from "@core/kernel/tokens.js";
import { localeSchema, type Locale } from "@mfm/mfm/shared/schemas.js";
import { mediaIdsIn } from "@mfm/mfm/shared/rich-text.js";
import type { ArticleLocaleData } from "@mfm/mfm/articles/infrastructure/articles-repository.js";
import { PublicRepository, type LiveArticle, type LivePage, type MediaRow } from "./public-repository.js";

/** Site slugs are organization slugs. */
export const siteParam = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "Unknown site");
const slugParam = z.string().trim().min(1).max(200);
const idParam = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const localeQuery = z.object({ locale: localeSchema.optional() }).strict();
export const listArticlesQuery = z
  .object({
    locale: localeSchema.optional(),
    category: z.string().trim().min(1).max(160).optional(),
    tag: z.string().trim().min(1).max(160).optional(),
    featured: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();
export type ListArticlesQuery = z.infer<typeof listArticlesQuery>;
export const searchQuery = z
  .object({
    q: z.string().trim().min(2, "Type at least 2 characters").max(100),
    locale: localeSchema.optional(),
    page: z.coerce.number().int().min(1).max(100).default(1),
    pageSize: z.coerce.number().int().min(1).max(30).default(10),
  })
  .strict();
export type SearchQuery = z.infer<typeof searchQuery>;

/** Returned instead of content when a slug moved: the API answers 301 to the current one. */
export interface Moved {
  movedTo: { locale: Locale; slug: string };
}

export interface PublicMedia {
  id: string;
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  alt: string | null;
  caption: string | null;
}

interface Term {
  id: string;
  slug: string;
  name: string;
}

export interface PublicArticleSummary {
  id: string;
  locale: Locale;
  title: string;
  slug: string;
  excerpt: string | null;
  readingMinutes: number;
  featured: boolean;
  publishedAt: string;
  updatedAt: string;
  category: Term | null;
  tags: Term[];
  featuredImage: PublicMedia | null;
  alternates: Partial<Record<Locale, string>>;
}

export interface PublicSeo {
  title: string;
  description: string | null;
  ogTitle: string;
  ogDescription: string | null;
  ogImage: PublicMedia | null;
  canonicalUrl: string | null;
  robots: string;
}

/** Where public URLs point: the API's own origin, for the media endpoint. */
export interface RequestOrigin {
  apiBase: string;
}

interface Taxonomy {
  categories: Map<string, Partial<Record<string, { name: string; slug: string }>>>;
  tags: Map<string, Partial<Record<string, { name: string; slug: string }>>>;
}

/**
 * The public, read-only content API the website reads (Phase 5). It only ever serves published
 * snapshots (see PublicRepository) and only the fields a visitor may see: no workflow state, no
 * internal titles, no editor ids or emails, no revision history.
 *
 * Localization: every call takes `locale` (en / ar); without it, the site's default locale. A
 * piece of content that is not published in the requested locale is a 404 for that locale, and
 * every detail response lists `alternates` (the slug in each other published locale) for
 * hreflang links and the site's language switcher.
 */
@Injectable()
export class PublicService {
  /** Site slug → organization id, cached briefly (the lookup runs on every request). */
  private readonly siteCache = new Map<string, { orgId: string | null; until: number }>();

  constructor(
    private readonly repo: PublicRepository,
    @Inject(FILE_STORAGE) private readonly files: IFileStorage,
  ) {}

  /** Run `fn` inside the site's tenant: RLS scopes every query to that organization. */
  private async inSite<T>(site: string, fn: (orgId: string) => Promise<T>): Promise<T> {
    const slug = siteParam.safeParse(site);
    if (!slug.success) throw NotFound("mfm.public.site_not_found", "This site does not exist.");
    const now = Date.now();
    let hit = this.siteCache.get(slug.data);
    if (!hit || hit.until < now) {
      hit = { orgId: await this.repo.organizationIdBySlug(slug.data), until: now + 60_000 };
      this.siteCache.set(slug.data, hit);
      if (this.siteCache.size > 500) this.siteCache.delete(this.siteCache.keys().next().value as string);
    }
    const orgId = hit.orgId;
    if (!orgId) throw NotFound("mfm.public.site_not_found", "This site does not exist.");
    return withContext({ organizationId: orgId, userId: undefined }, () => readInTenant(() => fn(orgId)));
  }

  private async localeOr(requested: Locale | undefined): Promise<{ locale: Locale; defaultLocale: Locale; siteUrl: string | null }> {
    const s = await this.repo.settings();
    return { locale: requested ?? s.defaultLocale, defaultLocale: s.defaultLocale, siteUrl: s.siteUrl };
  }

  // ─── Site ──────────────────────────────────────────────────────────────

  site(site: string) {
    return this.inSite(site, async () => {
      const s = await this.repo.settings();
      return { site, defaultLocale: s.defaultLocale, locales: ["en", "ar"] as Locale[], siteUrl: s.siteUrl };
    });
  }

  // ─── Articles ──────────────────────────────────────────────────────────

  listArticles(site: string, q: ListArticlesQuery, origin: RequestOrigin) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(q.locale);
      const tax = await this.taxonomy();
      const categoryId = q.category ? findTerm(tax.categories, locale, q.category) : undefined;
      const tagId = q.tag ? findTerm(tax.tags, locale, q.tag) : undefined;
      // An unknown category/tag is an empty list, not an error: links to retired topics still render.
      if ((q.category && !categoryId) || (q.tag && !tagId)) return { items: [], page: q.page, pageSize: q.pageSize, total: 0, locale };
      const res = await this.repo.listArticles({
        locale,
        page: q.page,
        pageSize: q.pageSize,
        ...(categoryId ? { categoryId } : {}),
        ...(tagId ? { tagId } : {}),
        ...(q.featured !== undefined ? { featured: q.featured } : {}),
      });
      const media = await this.mediaMap(site, origin, locale, res.items.map((a) => a.snapshot.featuredMediaId));
      return { items: res.items.map((a) => this.summary(a, locale, tax, media)), page: q.page, pageSize: q.pageSize, total: res.total, locale };
    });
  }

  article(site: string, slug: string, requested: Locale | undefined, origin: RequestOrigin) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(requested);
      const parsed = slugParam.safeParse(slug);
      const a = parsed.success ? await this.repo.articleBySlug(locale, parsed.data) : null;
      const l = a?.snapshot.locales[locale];
      if (!a || !l) {
        const moved = parsed.success ? await this.formerArticle(locale, parsed.data) : null;
        if (moved) return moved;
        throw NotFound("mfm.public.article_not_found", "This article does not exist.");
      }
      const tax = await this.taxonomy();
      const media = await this.mediaMap(site, origin, locale, [a.snapshot.featuredMediaId, l.ogMediaId, ...mediaIdsIn(l.body)]);
      const authors = await this.repo.authorNames([a.snapshot.authorId]);
      const summary = this.summary(a, locale, tax, media);
      return {
        ...summary,
        body: l.body,
        author: authors.has(a.snapshot.authorId) ? { name: authors.get(a.snapshot.authorId) as string } : null,
        seo: this.seo(l.seoTitle, l.title, l.seoDescription ?? l.excerpt, l, media, summary.featuredImage),
        /** Every image the body references, keyed by the id in its `image` nodes. */
        media: Object.fromEntries(mediaIdsIn(l.body).flatMap((id) => (media.has(id) ? [[id, media.get(id)]] : []))),
      };
    });
  }

  /** Search live articles (title, excerpt, body text) in one locale. */
  search(site: string, q: SearchQuery, origin: RequestOrigin) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(q.locale);
      const res = await this.repo.searchArticles(locale, q.q, q.page, q.pageSize);
      const tax = await this.taxonomy();
      const media = await this.mediaMap(site, origin, locale, res.items.map((a) => a.snapshot.featuredMediaId));
      return { q: q.q, locale, items: res.items.map((a) => this.summary(a, locale, tax, media)), page: q.page, pageSize: q.pageSize, total: res.total };
    });
  }

  private async formerArticle(locale: Locale, slug: string): Promise<Moved | null> {
    const id = await this.repo.articleIdByFormerSlug(locale, slug);
    if (!id) return null;
    const [current] = await this.repo.articlesByIds([id]);
    const slugNow = current?.snapshot.locales[locale]?.slug;
    return slugNow && slugNow !== slug ? { movedTo: { locale, slug: slugNow } } : null;
  }

  // ─── Pages ─────────────────────────────────────────────────────────────

  listPages(site: string, requested: Locale | undefined) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(requested);
      const pages = await this.repo.allLivePages();
      return {
        locale,
        items: pages
          .filter((p) => p.snapshot.locales[locale])
          .map((p) => ({ key: p.snapshot.key, title: p.snapshot.locales[locale]?.title ?? "", slug: p.snapshot.locales[locale]?.slug ?? "", updatedAt: p.revisedAt.toISOString(), alternates: alternates(p.snapshot.locales, locale) })),
      };
    });
  }

  page(site: string, keyOrSlug: string, requested: Locale | undefined, origin: RequestOrigin) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(requested);
      const parsed = slugParam.safeParse(keyOrSlug);
      const p = parsed.success ? await this.repo.pageByKeyOrSlug(locale, parsed.data) : null;
      const l = p?.snapshot.locales[locale];
      if (!p || !l) {
        const formerId = parsed.success ? await this.repo.pageIdByFormerSlug(locale, parsed.data) : null;
        const current = formerId ? await this.repo.livePageById(formerId) : null;
        const slugNow = current?.snapshot.locales[locale]?.slug;
        if (slugNow && slugNow !== parsed.data) return { movedTo: { locale, slug: slugNow } } satisfies Moved;
        throw NotFound("mfm.public.page_not_found", "This page does not exist.");
      }
      const sections = p.snapshot.sections
        .filter((s) => s.visible)
        .sort((a, b) => a.position - b.position)
        .map((s) => {
          const c = (s.content ?? {}) as { config?: unknown; en?: unknown; ar?: unknown };
          return { id: s.id, type: s.type, variant: s.variant, config: c.config ?? {}, content: c[locale] ?? null };
        })
        .filter((s) => s.content !== null || s.type === "case_studies" || s.type === "logo_wall" || s.type === "media_gallery");

      const ids: (string | null | undefined)[] = [l.ogMediaId];
      const articleIds: string[] = [];
      for (const s of sections) {
        collectMediaIds(s.config, ids);
        collectMediaIds(s.content, ids);
        const cfg = s.config as { articleIds?: unknown };
        if (s.type === "case_studies" && Array.isArray(cfg.articleIds)) articleIds.push(...cfg.articleIds.filter((x): x is string => typeof x === "string"));
      }
      const linked = await this.repo.articlesByIds([...new Set(articleIds)]);
      const linkedHere = linked.filter((a) => a.snapshot.locales[locale]);
      const media = await this.mediaMap(site, origin, locale, [...ids, ...linkedHere.map((a) => a.snapshot.featuredMediaId)]);
      const tax = await this.taxonomy();
      return {
        id: p.id,
        key: p.snapshot.key,
        locale,
        title: l.title,
        slug: l.slug,
        publishedAt: p.publishedAt.toISOString(),
        updatedAt: p.revisedAt.toISOString(),
        alternates: alternates(p.snapshot.locales, locale),
        seo: this.seo(l.seoTitle, l.title, l.seoDescription, l, media, null),
        sections,
        /** Every image the sections reference, keyed by media id. */
        media: Object.fromEntries([...media.entries()]),
        /** Live articles that case-study sections point at (non-live ones are left out). */
        articles: Object.fromEntries(linkedHere.map((a) => [a.id, this.summary(a, locale, tax, media)])),
      };
    });
  }

  // ─── Taxonomy ──────────────────────────────────────────────────────────

  categories(site: string, requested: Locale | undefined, origin: RequestOrigin) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(requested);
      const [cats, counts] = await Promise.all([this.repo.categories(), this.repo.liveCounts(locale)]);
      const media = await this.mediaMap(site, origin, locale, cats.map((c) => c.mediaId));
      return {
        locale,
        items: cats.flatMap((c) => {
          const l = c.locales.find((x) => x.locale === locale);
          if (!l) return [];
          return [{ id: c.id, name: l.name, slug: l.slug, description: l.description, seoTitle: l.seoTitle, seoDescription: l.seoDescription, image: c.mediaId ? (media.get(c.mediaId) ?? null) : null, articleCount: counts.categories.get(c.id) ?? 0 }];
        }),
      };
    });
  }

  tags(site: string, requested: Locale | undefined) {
    return this.inSite(site, async () => {
      const { locale } = await this.localeOr(requested);
      const [tags, counts] = await Promise.all([this.repo.tags(), this.repo.liveCounts(locale)]);
      return {
        locale,
        items: tags.flatMap((t) => {
          const l = t.locales.find((x) => x.locale === locale);
          return l ? [{ id: t.id, name: l.name, slug: l.slug, articleCount: counts.tags.get(t.id) ?? 0 }] : [];
        }),
      };
    });
  }

  // ─── Sitemap ───────────────────────────────────────────────────────────

  /**
   * Everything indexable, in every locale, for the website's sitemap.xml. Content marked
   * `noindex` is left out. Paths are returned, not full URLs: the website owns its URL scheme.
   */
  sitemap(site: string) {
    return this.inSite(site, async () => {
      const s = await this.repo.settings();
      const [articles, pages] = await Promise.all([this.repo.allLiveArticles(), this.repo.allLivePages()]);
      const entries: { type: "article" | "page"; key?: string; locale: Locale; slug: string; updatedAt: string; alternates: Partial<Record<Locale, string>> }[] = [];
      for (const p of pages) {
        for (const [loc, l] of Object.entries(p.snapshot.locales) as [Locale, { slug: string; robots: string } | undefined][]) {
          if (l && !l.robots.startsWith("noindex")) entries.push({ type: "page", key: p.snapshot.key, locale: loc, slug: l.slug, updatedAt: p.revisedAt.toISOString(), alternates: alternates(p.snapshot.locales, loc) });
        }
      }
      for (const a of articles) {
        for (const [loc, l] of Object.entries(a.snapshot.locales) as [Locale, ArticleLocaleData | undefined][]) {
          if (l && !l.robots.startsWith("noindex")) entries.push({ type: "article", locale: loc, slug: l.slug, updatedAt: a.revisedAt.toISOString(), alternates: alternates(a.snapshot.locales, loc) });
        }
      }
      return { siteUrl: s.siteUrl, defaultLocale: s.defaultLocale, entries };
    });
  }

  // ─── Media ─────────────────────────────────────────────────────────────

  /**
   * Where a public media id's bytes are. Only media that published content (or a category)
   * uses is served; anything else is a 404, so draft-only uploads stay private.
   * Returns either a URL to redirect to (R2) or the bytes (Core's local development driver,
   * whose URLs need a signed-in session).
   */
  mediaFile(site: string, id: string) {
    return this.inSite(site, async () => {
      if (!idParam.safeParse(id).success || !(await this.repo.isPublicMedia(id))) throw NotFound("mfm.public.media_not_found", "This file does not exist.");
      const [row] = await this.repo.media([id]);
      if (!row) throw NotFound("mfm.public.media_not_found", "This file does not exist.");
      const url = await this.files.getUrl({ id: row.fileId });
      if (/^https:\/\//i.test(url)) return { redirect: url, mimeType: row.mimeType };
      const { content } = await this.files.getContent({ id: row.fileId });
      return { content, mimeType: row.mimeType };
    });
  }

  // ─── helpers ───────────────────────────────────────────────────────────

  private summary(a: LiveArticle, locale: Locale, tax: Taxonomy, media: Map<string, PublicMedia>): PublicArticleSummary {
    const s = a.snapshot;
    const l = s.locales[locale] as ArticleLocaleData;
    const cat = s.categoryId ? tax.categories.get(s.categoryId)?.[locale] : undefined;
    return {
      id: a.id,
      locale,
      title: l.title,
      slug: l.slug,
      excerpt: l.excerpt,
      readingMinutes: l.readingMinutes,
      featured: s.featured,
      publishedAt: a.publishedAt.toISOString(),
      updatedAt: a.revisedAt.toISOString(),
      category: cat && s.categoryId ? { id: s.categoryId, slug: cat.slug, name: cat.name } : null,
      tags: s.tagIds.flatMap((id) => {
        const t = tax.tags.get(id)?.[locale];
        return t ? [{ id, slug: t.slug, name: t.name }] : [];
      }),
      featuredImage: s.featuredMediaId ? (media.get(s.featuredMediaId) ?? null) : null,
      alternates: alternates(s.locales, locale),
    };
  }

  private seo(
    seoTitle: string | null,
    title: string,
    description: string | null,
    l: { ogTitle: string | null; ogDescription: string | null; ogMediaId: string | null; canonicalUrl: string | null; robots: string },
    media: Map<string, PublicMedia>,
    fallbackImage: PublicMedia | null,
  ): PublicSeo {
    return {
      title: seoTitle || title,
      description,
      ogTitle: l.ogTitle || seoTitle || title,
      ogDescription: l.ogDescription || description,
      ogImage: (l.ogMediaId ? media.get(l.ogMediaId) : null) ?? fallbackImage,
      canonicalUrl: l.canonicalUrl,
      robots: l.robots,
    };
  }

  private async taxonomy(): Promise<Taxonomy> {
    const [cats, tags] = await Promise.all([this.repo.categories(), this.repo.tags()]);
    return {
      categories: new Map(cats.map((c) => [c.id, Object.fromEntries(c.locales.map((l) => [l.locale, { name: l.name, slug: l.slug }]))])),
      tags: new Map(tags.map((t) => [t.id, Object.fromEntries(t.locales.map((l) => [l.locale, { name: l.name, slug: l.slug }]))])),
    };
  }

  private async mediaMap(site: string, origin: RequestOrigin, locale: Locale, ids: (string | null | undefined)[]): Promise<Map<string, PublicMedia>> {
    const unique = [...new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0))];
    const rows = await this.repo.media(unique);
    return new Map(rows.map((r) => [r.id, toPublicMedia(r, locale, `${origin.apiBase}/api/public/mfm/${encodeURIComponent(site)}/media/${encodeURIComponent(r.id)}`)]));
  }
}

function toPublicMedia(r: MediaRow, locale: Locale, url: string): PublicMedia {
  return {
    id: r.id,
    url,
    mimeType: r.mimeType,
    width: r.width,
    height: r.height,
    alt: (locale === "ar" ? r.altAr : r.altEn) ?? null,
    caption: (locale === "ar" ? r.captionAr : r.captionEn) ?? null,
  };
}

function alternates(locales: Partial<Record<Locale, { slug: string } | undefined>>, current: Locale): Partial<Record<Locale, string>> {
  const out: Partial<Record<Locale, string>> = {};
  for (const [loc, l] of Object.entries(locales) as [Locale, { slug: string } | undefined][]) if (l && loc !== current) out[loc] = l.slug;
  return out;
}

function findTerm(terms: Taxonomy["categories"], locale: Locale, slug: string): string | undefined {
  const wanted = slug.toLowerCase();
  for (const [id, locs] of terms) if (locs[locale]?.slug === wanted) return id;
  return undefined;
}

/** Every media-library id in a section's config or localized content (any `mediaId`, plus rich-text images). */
function collectMediaIds(v: unknown, out: (string | null | undefined)[]): void {
  if (!v || typeof v !== "object") return;
  if (Array.isArray(v)) return v.forEach((x) => collectMediaIds(x, out));
  for (const [k, x] of Object.entries(v)) {
    if (k === "mediaId" && typeof x === "string") out.push(x);
    else if (k === "body") out.push(...mediaIdsIn(x));
    else collectMediaIds(x, out);
  }
}

export type { LivePage };
