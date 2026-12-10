import { Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { mfmId } from "@mfm/mfm/shared/ids.js";
import { EMPTY_DOC, readingMinutes } from "@mfm/mfm/shared/rich-text.js";
import type { Locale, Paged } from "@mfm/mfm/shared/schemas.js";
import type { ArticleStatus } from "../domain/workflow.js";

export interface ArticleLocaleData {
  title: string;
  slug: string;
  excerpt: string | null;
  body: unknown;
  readingMinutes: number;
  seoTitle: string | null;
  seoDescription: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogMediaId: string | null;
  canonicalUrl: string | null;
  robots: string;
}

/** The full editable content of an article: what a revision freezes and what publishing serves. */
export interface ArticleSnapshot {
  internalTitle: string;
  authorId: string;
  categoryId: string | null;
  featuredMediaId: string | null;
  featured: boolean;
  tagIds: string[];
  locales: Partial<Record<Locale, ArticleLocaleData>>;
}

export interface ArticleRow {
  id: string;
  internalTitle: string;
  status: ArticleStatus;
  authorId: string;
  categoryId: string | null;
  featuredMediaId: string | null;
  featured: boolean;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  publishedRevisionId: string | null;
  revisionCount: number;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ArticleListItem {
  id: string;
  internalTitle: string;
  status: ArticleStatus;
  isLive: boolean;
  authorId: string;
  categoryId: string | null;
  featured: boolean;
  titles: Partial<Record<Locale, string>>;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  updatedAt: Date;
}

export interface ListFilter {
  status?: ArticleStatus;
  q?: string;
  categoryId?: string;
  tagId?: string;
  authorId?: string;
  live?: boolean;
  page: number;
  pageSize: number;
}

const toRow = (r: {
  id: string;
  internal_title: string;
  status: string;
  author_id: string;
  category_id: string | null;
  featured_media_id: string | null;
  featured: boolean;
  scheduled_at: Date | null;
  published_at: Date | null;
  published_revision_id: string | null;
  revision_count: number;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
}): ArticleRow => ({
  id: r.id,
  internalTitle: r.internal_title,
  status: r.status as ArticleStatus,
  authorId: r.author_id,
  categoryId: r.category_id,
  featuredMediaId: r.featured_media_id,
  featured: r.featured,
  scheduledAt: r.scheduled_at,
  publishedAt: r.published_at,
  publishedRevisionId: r.published_revision_id,
  revisionCount: r.revision_count,
  createdBy: r.created_by,
  updatedBy: r.updated_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** The only code that knows how articles are stored. Runs on the ambient tenant transaction. */
@Injectable()
export class ArticlesRepository {
  async find(id: string, opts: { forUpdate?: boolean } = {}): Promise<ArticleRow | null> {
    let q = mfmDb().selectFrom("mfm_articles").selectAll().where("id", "=", id).where("deleted_at", "is", null);
    if (opts.forUpdate) q = q.forUpdate();
    const r = await q.executeTakeFirst();
    return r ? toRow(r) : null;
  }

  async list(f: ListFilter): Promise<Paged<ArticleListItem>> {
    let q = mfmDb().selectFrom("mfm_articles as a").where("a.deleted_at", "is", null);
    if (f.status) q = q.where("a.status", "=", f.status);
    if (f.categoryId) q = q.where("a.category_id", "=", f.categoryId);
    if (f.authorId) q = q.where("a.author_id", "=", f.authorId);
    if (f.live !== undefined) q = q.where("a.published_revision_id", f.live ? "is not" : "is", null);
    if (f.tagId) q = q.where((eb) => eb.exists(eb.selectFrom("mfm_article_tags as t").select("t.article_id").whereRef("t.article_id", "=", "a.id").where("t.tag_id", "=", f.tagId!)));
    if (f.q) {
      const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      q = q.where((eb) =>
        eb.or([
          eb("a.internal_title", "ilike", like),
          eb.exists(eb.selectFrom("mfm_article_locales as l").select("l.article_id").whereRef("l.article_id", "=", "a.id").where("l.title", "ilike", like)),
        ]),
      );
    }
    const total = await q.select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
    const rows = await q
      .selectAll("a")
      .orderBy("a.updated_at", "desc")
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize)
      .execute();
    const ids = rows.map((r) => r.id);
    const titles = ids.length
      ? await mfmDb().selectFrom("mfm_article_locales").select(["article_id", "locale", "title"]).where("article_id", "in", ids).execute()
      : [];
    return {
      items: rows.map((r) => ({
        id: r.id,
        internalTitle: r.internal_title,
        status: r.status as ArticleStatus,
        isLive: r.published_revision_id !== null,
        authorId: r.author_id,
        categoryId: r.category_id,
        featured: r.featured,
        titles: Object.fromEntries(titles.filter((t) => t.article_id === r.id).map((t) => [t.locale, t.title])),
        scheduledAt: r.scheduled_at,
        publishedAt: r.published_at,
        updatedAt: r.updated_at,
      })),
      page: f.page,
      pageSize: f.pageSize,
      total: Number(total.n),
    };
  }

  async snapshot(id: string): Promise<ArticleSnapshot> {
    const row = await mfmDb().selectFrom("mfm_articles").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    const locales = await mfmDb().selectFrom("mfm_article_locales").selectAll().where("article_id", "=", id).execute();
    const tags = await mfmDb()
      .selectFrom("mfm_article_tags as at")
      .innerJoin("mfm_tags as t", "t.id", "at.tag_id")
      .select("at.tag_id")
      .where("at.article_id", "=", id)
      .where("t.deleted_at", "is", null)
      .orderBy("at.tag_id")
      .execute();
    return {
      internalTitle: row.internal_title,
      authorId: row.author_id,
      categoryId: row.category_id,
      featuredMediaId: row.featured_media_id,
      featured: row.featured,
      tagIds: tags.map((t) => t.tag_id),
      locales: Object.fromEntries(
        locales
          .sort((a, b) => a.locale.localeCompare(b.locale))
          .map((l) => [
            l.locale,
            {
              title: l.title,
              slug: l.slug,
              excerpt: l.excerpt,
              body: l.body,
              readingMinutes: l.reading_minutes,
              seoTitle: l.seo_title,
              seoDescription: l.seo_description,
              ogTitle: l.og_title,
              ogDescription: l.og_description,
              ogMediaId: l.og_media_id,
              canonicalUrl: l.canonical_url,
              robots: l.robots,
            },
          ]),
      ),
    };
  }

  async insert(input: { internalTitle: string; authorId: string; categoryId: string | null; featuredMediaId: string | null; featured: boolean }): Promise<string> {
    const id = mfmId("art");
    await mfmDb()
      .insertInto("mfm_articles")
      .values({
        id,
        organization_id: requireOrganizationId(),
        internal_title: input.internalTitle,
        author_id: input.authorId,
        category_id: input.categoryId,
        featured_media_id: input.featuredMediaId,
        featured: input.featured,
        created_by: input.authorId,
        updated_by: input.authorId,
      })
      .execute();
    return id;
  }

  async updateFields(id: string, set: Partial<{ internalTitle: string; categoryId: string | null; featuredMediaId: string | null; featured: boolean; status: ArticleStatus; updatedBy: string }>): Promise<void> {
    const values = {
      ...(set.internalTitle !== undefined ? { internal_title: set.internalTitle } : {}),
      ...(set.categoryId !== undefined ? { category_id: set.categoryId } : {}),
      ...(set.featuredMediaId !== undefined ? { featured_media_id: set.featuredMediaId } : {}),
      ...(set.featured !== undefined ? { featured: set.featured } : {}),
      ...(set.status !== undefined ? { status: set.status } : {}),
      ...(set.updatedBy !== undefined ? { updated_by: set.updatedBy } : {}),
    };
    if (Object.keys(values).length) await mfmDb().updateTable("mfm_articles").set(values).where("id", "=", id).execute();
  }

  async upsertLocale(id: string, locale: Locale, l: Omit<ArticleLocaleData, "readingMinutes" | "robots"> & { robots?: string }): Promise<void> {
    const body = l.body ?? EMPTY_DOC;
    const row = {
      organization_id: requireOrganizationId(),
      article_id: id,
      locale,
      title: l.title,
      slug: l.slug,
      excerpt: l.excerpt,
      body: JSON.stringify(body),
      reading_minutes: readingMinutes(body),
      seo_title: l.seoTitle,
      seo_description: l.seoDescription,
      og_title: l.ogTitle,
      og_description: l.ogDescription,
      og_media_id: l.ogMediaId,
      canonical_url: l.canonicalUrl,
      robots: l.robots ?? "index,follow",
    };
    const { organization_id: _o, article_id: _a, locale: _l, ...update } = row;
    await mfmDb()
      .insertInto("mfm_article_locales")
      .values(row)
      .onConflict((oc) => oc.columns(["article_id", "locale"]).doUpdateSet(update))
      .execute();
  }

  async deleteLocales(id: string, locales: Locale[]): Promise<void> {
    if (locales.length) await mfmDb().deleteFrom("mfm_article_locales").where("article_id", "=", id).where("locale", "in", locales).execute();
  }

  async replaceTags(id: string, tagIds: string[]): Promise<void> {
    await mfmDb().deleteFrom("mfm_article_tags").where("article_id", "=", id).execute();
    const unique = [...new Set(tagIds)];
    if (unique.length) {
      await mfmDb()
        .insertInto("mfm_article_tags")
        .values(unique.map((tag_id) => ({ organization_id: requireOrganizationId(), article_id: id, tag_id })))
        .execute();
    }
  }

  /** Write a snapshot back into the working copy (revision restore). */
  async applySnapshot(id: string, snap: ArticleSnapshot, actorId: string): Promise<void> {
    await this.updateFields(id, { internalTitle: snap.internalTitle, categoryId: snap.categoryId, featuredMediaId: snap.featuredMediaId, featured: snap.featured, updatedBy: actorId });
    await this.deleteLocales(id, (["en", "ar"] as const).filter((l) => !snap.locales[l]));
    for (const loc of ["en", "ar"] as const) {
      const l = snap.locales[loc];
      if (l) await this.upsertLocale(id, loc, l);
    }
    await this.replaceTags(id, snap.tagIds);
  }

  async addRevision(id: string, reason: "save" | "submit" | "approve" | "publish" | "restore", snapshot: ArticleSnapshot, editorId: string): Promise<{ id: string; number: number }> {
    const bumped = await mfmDb()
      .updateTable("mfm_articles")
      .set((eb) => ({ revision_count: eb("revision_count", "+", 1) }))
      .where("id", "=", id)
      .returning("revision_count")
      .executeTakeFirstOrThrow();
    const revId = mfmId("arv");
    await mfmDb()
      .insertInto("mfm_article_revisions")
      .values({ id: revId, organization_id: requireOrganizationId(), article_id: id, number: bumped.revision_count, reason, snapshot: JSON.stringify(snapshot), editor_id: editorId })
      .execute();
    return { id: revId, number: bumped.revision_count };
  }

  listRevisions(id: string) {
    return mfmDb()
      .selectFrom("mfm_article_revisions")
      .select(["id", "number", "reason", "editor_id as editorId", "created_at as createdAt"])
      .where("article_id", "=", id)
      .orderBy("number", "desc")
      .execute();
  }

  async getRevision(id: string, number: number): Promise<{ id: string; number: number; reason: string; snapshot: ArticleSnapshot; editorId: string; createdAt: Date } | null> {
    const r = await mfmDb().selectFrom("mfm_article_revisions").selectAll().where("article_id", "=", id).where("number", "=", number).executeTakeFirst();
    return r ? { id: r.id, number: r.number, reason: r.reason, snapshot: r.snapshot as ArticleSnapshot, editorId: r.editor_id, createdAt: r.created_at } : null;
  }

  async publishedSnapshot(revisionId: string): Promise<ArticleSnapshot | null> {
    const r = await mfmDb().selectFrom("mfm_article_revisions").select("snapshot").where("id", "=", revisionId).executeTakeFirst();
    return (r?.snapshot as ArticleSnapshot | undefined) ?? null;
  }

  async addTransition(id: string, from: ArticleStatus, to: ArticleStatus, actorId: string | null, note: string | null): Promise<void> {
    await mfmDb()
      .insertInto("mfm_article_transitions")
      .values({ id: mfmId("atr"), organization_id: requireOrganizationId(), article_id: id, from_status: from, to_status: to, actor_id: actorId, note })
      .execute();
  }

  listTransitions(id: string, limit = 30) {
    return mfmDb()
      .selectFrom("mfm_article_transitions")
      .select(["from_status as from", "to_status as to", "actor_id as actorId", "note", "created_at as at"])
      .where("article_id", "=", id)
      .orderBy("created_at", "desc")
      .limit(limit)
      .execute();
  }

  async setStatus(id: string, to: ArticleStatus, patch: { scheduledAt?: Date | null; publishedAt?: Date | null; publishedRevisionId?: string | null; updatedBy: string | null }): Promise<void> {
    await mfmDb()
      .updateTable("mfm_articles")
      .set({
        status: to,
        ...(patch.scheduledAt !== undefined ? { scheduled_at: patch.scheduledAt } : {}),
        ...(patch.publishedAt !== undefined ? { published_at: patch.publishedAt } : {}),
        ...(patch.publishedRevisionId !== undefined ? { published_revision_id: patch.publishedRevisionId } : {}),
        ...(patch.updatedBy ? { updated_by: patch.updatedBy } : {}),
      })
      .where("id", "=", id)
      .execute();
  }

  /** Due scheduled articles in the current organization, oldest first. */
  async dueScheduled(now: Date): Promise<string[]> {
    const rows = await mfmDb()
      .selectFrom("mfm_articles")
      .select("id")
      .where("status", "=", "scheduled")
      .where("scheduled_at", "<=", now)
      .where("deleted_at", "is", null)
      .orderBy("scheduled_at")
      .limit(100)
      .execute();
    return rows.map((r) => r.id);
  }

  async softDelete(id: string): Promise<void> {
    await mfmDb().updateTable("mfm_articles").set({ deleted_at: sql<Date>`now()` }).where("id", "=", id).execute();
  }

  /** Slugs are unique per organization and language; a soft-deleted article frees its slugs. */
  async freeSlugs(id: string): Promise<void> {
    await mfmDb()
      .updateTable("mfm_article_locales")
      .set({ slug: sql<string>`left(slug, 140) || '-deleted-' || substr(md5(random()::text), 1, 6)` })
      .where("article_id", "=", id)
      .execute();
  }
}
