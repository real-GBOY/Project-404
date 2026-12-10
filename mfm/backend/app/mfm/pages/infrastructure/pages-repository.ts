import { Injectable } from "@nestjs/common";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { mfmId } from "@mfm/mfm/shared/ids.js";
import type { Locale } from "@mfm/mfm/shared/schemas.js";

export type PageStatus = "draft" | "scheduled" | "published" | "archived";

export interface PageLocaleData {
  title: string;
  slug: string;
  seoTitle: string | null;
  seoDescription: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogMediaId: string | null;
  canonicalUrl: string | null;
  robots: string;
}

export interface PageSection {
  id: string;
  type: string;
  position: number;
  visible: boolean;
  variant: string;
  content: Record<string, unknown>;
}

/** Everything a page shows: what a revision freezes and what the public site serves. */
export interface PageSnapshot {
  key: string;
  internalTitle: string;
  locales: Partial<Record<Locale, PageLocaleData>>;
  sections: PageSection[];
}

export interface PageRow {
  id: string;
  key: string;
  internalTitle: string;
  status: PageStatus;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  publishedRevisionId: string | null;
  revisionCount: number;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class PagesRepository {
  async find(id: string, forUpdate = false): Promise<PageRow | null> {
    let q = mfmDb().selectFrom("mfm_pages").selectAll().where("id", "=", id).where("deleted_at", "is", null);
    if (forUpdate) q = q.forUpdate();
    const r = await q.executeTakeFirst();
    return r
      ? {
          id: r.id,
          key: r.key,
          internalTitle: r.internal_title,
          status: r.status as PageStatus,
          scheduledAt: r.scheduled_at,
          publishedAt: r.published_at,
          publishedRevisionId: r.published_revision_id,
          revisionCount: r.revision_count,
          createdBy: r.created_by,
          updatedBy: r.updated_by,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }
      : null;
  }

  async list() {
    const rows = await mfmDb().selectFrom("mfm_pages").selectAll().where("deleted_at", "is", null).orderBy("key").execute();
    const ids = rows.map((r) => r.id);
    const titles = ids.length ? await mfmDb().selectFrom("mfm_page_locales").select(["page_id", "locale", "title", "slug"]).where("page_id", "in", ids).execute() : [];
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      internalTitle: r.internal_title,
      status: r.status as PageStatus,
      isLive: r.published_revision_id !== null,
      titles: Object.fromEntries(titles.filter((t) => t.page_id === r.id).map((t) => [t.locale, t.title])),
      slugs: Object.fromEntries(titles.filter((t) => t.page_id === r.id).map((t) => [t.locale, t.slug])),
      scheduledAt: r.scheduled_at,
      publishedAt: r.published_at,
      updatedAt: r.updated_at,
    }));
  }

  async insert(key: string, internalTitle: string, actorId: string): Promise<string> {
    const id = mfmId("pag");
    await mfmDb()
      .insertInto("mfm_pages")
      .values({ id, organization_id: requireOrganizationId(), key, internal_title: internalTitle, created_by: actorId, updated_by: actorId })
      .execute();
    return id;
  }

  async setTitle(id: string, internalTitle: string, actorId: string) {
    await mfmDb().updateTable("mfm_pages").set({ internal_title: internalTitle, updated_by: actorId }).where("id", "=", id).execute();
  }

  async touch(id: string, actorId: string) {
    await mfmDb().updateTable("mfm_pages").set({ updated_by: actorId }).where("id", "=", id).execute();
  }

  async upsertLocale(id: string, locale: Locale, l: PageLocaleData) {
    const row = {
      organization_id: requireOrganizationId(),
      page_id: id,
      locale,
      title: l.title,
      slug: l.slug,
      seo_title: l.seoTitle,
      seo_description: l.seoDescription,
      og_title: l.ogTitle,
      og_description: l.ogDescription,
      og_media_id: l.ogMediaId,
      canonical_url: l.canonicalUrl,
      robots: l.robots,
    };
    const { organization_id: _o, page_id: _p, locale: _l, ...update } = row;
    await mfmDb()
      .insertInto("mfm_page_locales")
      .values(row)
      .onConflict((oc) => oc.columns(["page_id", "locale"]).doUpdateSet(update))
      .execute();
  }

  async deleteLocales(id: string, locales: Locale[]) {
    if (locales.length) await mfmDb().deleteFrom("mfm_page_locales").where("page_id", "=", id).where("locale", "in", locales).execute();
  }

  async replaceSections(id: string, sections: Omit<PageSection, "id" | "position">[]) {
    await mfmDb().deleteFrom("mfm_page_sections").where("page_id", "=", id).execute();
    if (!sections.length) return;
    const org = requireOrganizationId();
    await mfmDb()
      .insertInto("mfm_page_sections")
      .values(
        sections.map((s, position) => ({
          id: mfmId("sec"),
          organization_id: org,
          page_id: id,
          type: s.type,
          position,
          visible: s.visible,
          variant: s.variant,
          content: JSON.stringify(s.content),
        })),
      )
      .execute();
  }

  async snapshot(id: string): Promise<PageSnapshot> {
    const page = await mfmDb().selectFrom("mfm_pages").select(["key", "internal_title"]).where("id", "=", id).executeTakeFirstOrThrow();
    const locales = await mfmDb().selectFrom("mfm_page_locales").selectAll().where("page_id", "=", id).orderBy("locale").execute();
    const sections = await mfmDb().selectFrom("mfm_page_sections").selectAll().where("page_id", "=", id).orderBy("position").execute();
    return {
      key: page.key,
      internalTitle: page.internal_title,
      locales: Object.fromEntries(
        locales.map((l) => [
          l.locale,
          {
            title: l.title,
            slug: l.slug,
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
      sections: sections.map((s) => ({ id: s.id, type: s.type, position: s.position, visible: s.visible, variant: s.variant, content: s.content as Record<string, unknown> })),
    };
  }

  async addRevision(id: string, reason: "save" | "publish" | "restore", snapshot: PageSnapshot, editorId: string) {
    const bumped = await mfmDb()
      .updateTable("mfm_pages")
      .set((eb) => ({ revision_count: eb("revision_count", "+", 1) }))
      .where("id", "=", id)
      .returning("revision_count")
      .executeTakeFirstOrThrow();
    const revId = mfmId("prv");
    await mfmDb()
      .insertInto("mfm_page_revisions")
      .values({ id: revId, organization_id: requireOrganizationId(), page_id: id, number: bumped.revision_count, reason, snapshot: JSON.stringify(snapshot), editor_id: editorId })
      .execute();
    return { id: revId, number: bumped.revision_count };
  }

  listRevisions(id: string) {
    return mfmDb()
      .selectFrom("mfm_page_revisions")
      .select(["id", "number", "reason", "editor_id as editorId", "created_at as createdAt"])
      .where("page_id", "=", id)
      .orderBy("number", "desc")
      .execute();
  }

  async getRevision(id: string, number: number) {
    const r = await mfmDb().selectFrom("mfm_page_revisions").selectAll().where("page_id", "=", id).where("number", "=", number).executeTakeFirst();
    return r ? { id: r.id, number: r.number, reason: r.reason, snapshot: r.snapshot as PageSnapshot, editorId: r.editor_id, createdAt: r.created_at } : null;
  }

  async revisionSnapshot(revisionId: string): Promise<PageSnapshot | null> {
    const r = await mfmDb().selectFrom("mfm_page_revisions").select("snapshot").where("id", "=", revisionId).executeTakeFirst();
    return (r?.snapshot as PageSnapshot | undefined) ?? null;
  }

  async setStatus(id: string, status: PageStatus, patch: { scheduledAt?: Date | null; publishedAt?: Date | null; publishedRevisionId?: string | null; updatedBy?: string | null }) {
    await mfmDb()
      .updateTable("mfm_pages")
      .set({
        status,
        ...(patch.scheduledAt !== undefined ? { scheduled_at: patch.scheduledAt } : {}),
        ...(patch.publishedAt !== undefined ? { published_at: patch.publishedAt } : {}),
        ...(patch.publishedRevisionId !== undefined ? { published_revision_id: patch.publishedRevisionId } : {}),
        ...(patch.updatedBy ? { updated_by: patch.updatedBy } : {}),
      })
      .where("id", "=", id)
      .execute();
  }

  async dueScheduled(now: Date): Promise<string[]> {
    const rows = await mfmDb()
      .selectFrom("mfm_pages")
      .select("id")
      .where("status", "=", "scheduled")
      .where("scheduled_at", "<=", now)
      .where("deleted_at", "is", null)
      .orderBy("scheduled_at")
      .limit(100)
      .execute();
    return rows.map((r) => r.id);
  }
}
