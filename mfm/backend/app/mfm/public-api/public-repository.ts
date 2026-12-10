import { Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { currentExecutor } from "@core/kernel/db/db.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import type { Locale } from "@mfm/mfm/shared/schemas.js";
import type { ArticleSnapshot } from "@mfm/mfm/articles/infrastructure/articles-repository.js";
import type { PageSnapshot } from "@mfm/mfm/pages/infrastructure/pages-repository.js";

export interface LiveArticle {
  id: string;
  publishedAt: Date;
  revisedAt: Date;
  snapshot: ArticleSnapshot;
}

export interface LivePage {
  id: string;
  publishedAt: Date;
  revisedAt: Date;
  snapshot: PageSnapshot;
}

export interface ArticleFilter {
  locale: Locale;
  categoryId?: string;
  tagId?: string;
  featured?: boolean;
  page: number;
  pageSize: number;
}

export interface MediaRow {
  id: string;
  fileId: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  altEn: string | null;
  altAr: string | null;
  captionEn: string | null;
  captionAr: string | null;
}

/**
 * Read-only queries for the public website. Every query here reads PUBLISHED SNAPSHOTS only
 * (mfm_*_revisions joined through published_revision_id), never the working copy, so a draft,
 * an unpublished edit to a live article, or an unpublished page can never reach the public API.
 * All calls except `organizationIdBySlug` run inside the site's tenant (RLS applies).
 */
@Injectable()
export class PublicRepository {
  /**
   * Resolve a site slug to its organization. The organizations table is visible only to members
   * under RLS, and a public visitor is nobody's member, so this ONE lookup (id by slug, nothing
   * else) runs in a system context, like Core's login resolves the tenant before issuing tokens.
   */
  async organizationIdBySlug(slug: string): Promise<string | null> {
    return runAsSystem(async () => {
      const row = await currentExecutor().selectFrom("organizations").select("id").where("slug", "=", slug).executeTakeFirst();
      return row?.id ?? null;
    });
  }

  async settings(): Promise<{ defaultLocale: Locale; siteUrl: string | null }> {
    const row = await mfmDb().selectFrom("mfm_settings").select(["default_locale", "site_url"]).executeTakeFirst();
    return { defaultLocale: (row?.default_locale ?? "en") as Locale, siteUrl: row?.site_url ?? null };
  }

  private liveArticles() {
    return mfmDb()
      .selectFrom("mfm_articles as a")
      .innerJoin("mfm_article_revisions as r", "r.id", "a.published_revision_id")
      .where("a.deleted_at", "is", null)
      .where("a.published_revision_id", "is not", null)
      .where("a.published_at", "is not", null);
  }

  async listArticles(f: ArticleFilter): Promise<{ items: LiveArticle[]; total: number }> {
    let q = this.liveArticles().where(sql<boolean>`(r.snapshot -> 'locales' -> ${f.locale}) is not null`);
    if (f.categoryId) q = q.where(sql<boolean>`r.snapshot ->> 'categoryId' = ${f.categoryId}`);
    if (f.tagId) q = q.where(sql<boolean>`r.snapshot -> 'tagIds' @> jsonb_build_array(${f.tagId}::text)`);
    if (f.featured !== undefined) q = q.where(sql<boolean>`coalesce((r.snapshot ->> 'featured')::boolean, false) = ${f.featured}`);
    const [rows, total] = await Promise.all([
      q
        .select(["a.id", "a.published_at", "r.created_at", "r.snapshot"])
        .orderBy("a.published_at", "desc")
        .orderBy("a.id")
        .limit(f.pageSize)
        .offset((f.page - 1) * f.pageSize)
        .execute(),
      q.select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toLiveArticle), total: Number(total.n) };
  }

  async articleBySlug(locale: Locale, slug: string): Promise<LiveArticle | null> {
    const row = await this.liveArticles()
      .where(sql<boolean>`r.snapshot -> 'locales' -> ${locale} ->> 'slug' = ${slug}`)
      .select(["a.id", "a.published_at", "r.created_at", "r.snapshot"])
      .orderBy("a.published_at", "desc")
      .limit(1)
      .executeTakeFirst();
    return row ? toLiveArticle(row) : null;
  }

  /**
   * Old-slug redirects: the live article that USED this slug in an earlier published revision.
   * Links shared before a slug change keep working (the API answers 301 to the current slug).
   */
  async articleIdByFormerSlug(locale: Locale, slug: string): Promise<string | null> {
    const row = await mfmDb()
      .selectFrom("mfm_article_revisions as r")
      .innerJoin("mfm_articles as a", "a.id", "r.article_id")
      .select("a.id")
      .where("a.deleted_at", "is", null)
      .where("a.published_revision_id", "is not", null)
      .where("r.reason", "=", "publish")
      .where(sql<boolean>`r.snapshot -> 'locales' -> ${locale} ->> 'slug' = ${slug}`)
      .orderBy("r.created_at", "desc")
      .limit(1)
      .executeTakeFirst();
    return row?.id ?? null;
  }

  async pageIdByFormerSlug(locale: Locale, slug: string): Promise<string | null> {
    const row = await mfmDb()
      .selectFrom("mfm_page_revisions as r")
      .innerJoin("mfm_pages as p", "p.id", "r.page_id")
      .select("p.id")
      .where("p.deleted_at", "is", null)
      .where("p.published_revision_id", "is not", null)
      .where("r.reason", "=", "publish")
      .where(sql<boolean>`r.snapshot -> 'locales' -> ${locale} ->> 'slug' = ${slug}`)
      .orderBy("r.created_at", "desc")
      .limit(1)
      .executeTakeFirst();
    return row?.id ?? null;
  }

  async livePageById(id: string): Promise<LivePage | null> {
    const row = await this.livePages().where("p.id", "=", id).select(["p.id", "p.published_at", "r.created_at", "r.snapshot"]).executeTakeFirst();
    return row ? toLivePage(row) : null;
  }

  /**
   * Search live articles in one locale: title, excerpt and the body's text (every `text` value in
   * the rich-text JSON, so node names like "paragraph" never match). Case-insensitive substring;
   * `%`, `_` and `\` in the query are matched literally. Title matches rank first.
   */
  async searchArticles(locale: Locale, q: string, page: number, pageSize: number): Promise<{ items: LiveArticle[]; total: number }> {
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const loc = sql`r.snapshot -> 'locales' -> ${locale}`;
    const title = sql<boolean>`(${loc} ->> 'title') ilike ${pattern}`;
    const match = sql<boolean>`(${title} or coalesce(${loc} ->> 'excerpt', '') ilike ${pattern} or jsonb_path_query_array(coalesce(${loc} -> 'body', '{}'::jsonb), 'lax $.**.text')::text ilike ${pattern})`;
    const base = this.liveArticles().where(sql<boolean>`(${loc}) is not null`).where(match);
    const [rows, total] = await Promise.all([
      base
        .select(["a.id", "a.published_at", "r.created_at", "r.snapshot"])
        .orderBy(sql`case when ${title} then 0 else 1 end`)
        .orderBy("a.published_at", "desc")
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toLiveArticle), total: Number(total.n) };
  }

  /** Live articles by id (case-study sections), in the given order, skipping any that are not live. */
  async articlesByIds(ids: string[]): Promise<LiveArticle[]> {
    if (!ids.length) return [];
    const rows = await this.liveArticles().where("a.id", "in", ids).select(["a.id", "a.published_at", "r.created_at", "r.snapshot"]).execute();
    const byId = new Map(rows.map((r) => [r.id, toLiveArticle(r)]));
    return ids.map((id) => byId.get(id)).filter((x): x is LiveArticle => !!x);
  }

  /** Every live article, newest first, for the sitemap. */
  async allLiveArticles(limit = 5000): Promise<LiveArticle[]> {
    const rows = await this.liveArticles().select(["a.id", "a.published_at", "r.created_at", "r.snapshot"]).orderBy("a.published_at", "desc").limit(limit).execute();
    return rows.map(toLiveArticle);
  }

  private livePages() {
    return mfmDb()
      .selectFrom("mfm_pages as p")
      .innerJoin("mfm_page_revisions as r", "r.id", "p.published_revision_id")
      .where("p.deleted_at", "is", null)
      .where("p.published_revision_id", "is not", null)
      .where("p.published_at", "is not", null);
  }

  async pageByKeyOrSlug(locale: Locale, keyOrSlug: string): Promise<LivePage | null> {
    const byKey = await this.livePages().where("p.key", "=", keyOrSlug).select(["p.id", "p.published_at", "r.created_at", "r.snapshot"]).executeTakeFirst();
    if (byKey) return toLivePage(byKey);
    const bySlug = await this.livePages()
      .where(sql<boolean>`r.snapshot -> 'locales' -> ${locale} ->> 'slug' = ${keyOrSlug}`)
      .select(["p.id", "p.published_at", "r.created_at", "r.snapshot"])
      .orderBy("p.published_at", "desc")
      .limit(1)
      .executeTakeFirst();
    return bySlug ? toLivePage(bySlug) : null;
  }

  async allLivePages(): Promise<LivePage[]> {
    const rows = await this.livePages().select(["p.id", "p.published_at", "r.created_at", "r.snapshot"]).orderBy("p.key").execute();
    return rows.map(toLivePage);
  }

  async categories(): Promise<{ id: string; mediaId: string | null; position: number; locales: { locale: string; name: string; slug: string; description: string | null; seoTitle: string | null; seoDescription: string | null }[] }[]> {
    const cats = await mfmDb().selectFrom("mfm_categories").select(["id", "media_id", "position"]).where("deleted_at", "is", null).orderBy("position").orderBy("id").execute();
    if (!cats.length) return [];
    const locs = await mfmDb()
      .selectFrom("mfm_category_locales")
      .select(["category_id", "locale", "name", "slug", "description", "seo_title", "seo_description"])
      .where("category_id", "in", cats.map((c) => c.id))
      .execute();
    return cats.map((c) => ({
      id: c.id,
      mediaId: c.media_id,
      position: c.position,
      locales: locs
        .filter((l) => l.category_id === c.id)
        .map((l) => ({ locale: l.locale, name: l.name, slug: l.slug, description: l.description, seoTitle: l.seo_title, seoDescription: l.seo_description })),
    }));
  }

  async tags(): Promise<{ id: string; locales: { locale: string; name: string; slug: string }[] }[]> {
    const tags = await mfmDb().selectFrom("mfm_tags").select("id").where("deleted_at", "is", null).orderBy("id").execute();
    if (!tags.length) return [];
    const locs = await mfmDb().selectFrom("mfm_tag_locales").select(["tag_id", "locale", "name", "slug"]).where("tag_id", "in", tags.map((t) => t.id)).execute();
    return tags.map((t) => ({ id: t.id, locales: locs.filter((l) => l.tag_id === t.id).map((l) => ({ locale: l.locale, name: l.name, slug: l.slug })) }));
  }

  /** How many live articles use each category / tag, in a locale (for "topics" lists on the site). */
  async liveCounts(locale: Locale): Promise<{ categories: Map<string, number>; tags: Map<string, number> }> {
    const rows = await this.liveArticles()
      .where(sql<boolean>`(r.snapshot -> 'locales' -> ${locale}) is not null`)
      .select(sql<string | null>`r.snapshot ->> 'categoryId'`.as("category_id"))
      .select(sql<string[]>`coalesce(r.snapshot -> 'tagIds', '[]'::jsonb)`.as("tag_ids"))
      .execute();
    const categories = new Map<string, number>();
    const tags = new Map<string, number>();
    for (const r of rows) {
      if (r.category_id) categories.set(r.category_id, (categories.get(r.category_id) ?? 0) + 1);
      for (const t of r.tag_ids ?? []) tags.set(t, (tags.get(t) ?? 0) + 1);
    }
    return { categories, tags };
  }

  async media(ids: string[]): Promise<MediaRow[]> {
    if (!ids.length) return [];
    const rows = await mfmDb()
      .selectFrom("mfm_media")
      .select(["id", "file_id", "mime_type", "width", "height", "alt_en", "alt_ar", "caption_en", "caption_ar"])
      .where("id", "in", ids)
      .where("deleted_at", "is", null)
      .execute();
    return rows.map((r) => ({ id: r.id, fileId: r.file_id, mimeType: r.mime_type, width: r.width, height: r.height, altEn: r.alt_en, altAr: r.alt_ar, captionEn: r.caption_en, captionAr: r.caption_ar }));
  }

  /**
   * Whether a media item may be served publicly: it is in the library (not deleted) AND something
   * the public can already see uses it: a live article's or page's published snapshot, or a
   * category image. Media that only a draft uses stays private.
   * `position(... in text)` is a plain substring test (no LIKE wildcards); ids are random and
   * quoted, so a match is exact in practice.
   */
  async isPublicMedia(id: string): Promise<boolean> {
    const needle = JSON.stringify(id);
    const r = await sql<{ ok: boolean }>`
      select exists (
        select 1 from mfm_media m where m.id = ${id} and m.deleted_at is null and (
          exists (select 1 from mfm_articles a join mfm_article_revisions r on r.id = a.published_revision_id
                  where a.deleted_at is null and position(${needle} in r.snapshot::text) > 0)
          or exists (select 1 from mfm_pages p join mfm_page_revisions r on r.id = p.published_revision_id
                  where p.deleted_at is null and position(${needle} in r.snapshot::text) > 0)
          or exists (select 1 from mfm_categories c where c.deleted_at is null and c.media_id = ${id})
        )
      ) as ok`.execute(mfmDb());
    return r.rows[0]?.ok === true;
  }

  /** Public display names of article authors. Email and every other account field stay private. */
  async authorNames(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await currentExecutor().selectFrom("users").select(["id", "display_name"]).where("id", "in", ids).execute();
    return new Map(rows.filter((r) => r.display_name).map((r) => [r.id, r.display_name as string]));
  }
}

const toLiveArticle = (r: { id: string; published_at: Date | null; created_at: Date; snapshot: unknown }): LiveArticle => ({
  id: r.id,
  publishedAt: r.published_at as Date,
  revisedAt: r.created_at,
  snapshot: r.snapshot as ArticleSnapshot,
});

const toLivePage = (r: { id: string; published_at: Date | null; created_at: Date; snapshot: unknown }): LivePage => ({
  id: r.id,
  publishedAt: r.published_at as Date,
  revisedAt: r.created_at,
  snapshot: r.snapshot as PageSnapshot,
});
