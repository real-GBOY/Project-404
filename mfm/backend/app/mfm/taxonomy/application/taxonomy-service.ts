import { Inject, Injectable } from "@nestjs/common";
import type { IAuditLogger } from "@core/contracts/index.js";
import { readInTenant, type UnitOfWork } from "@core/kernel/db/db.js";
import { Conflict, NotFound } from "@core/kernel/errors.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { mapDbErrors, SLUG_CONFLICTS } from "@mfm/mfm/shared/db-errors.js";
import { mfmId } from "@mfm/mfm/shared/ids.js";
import { syncMediaUsage } from "@mfm/mfm/shared/media-usage.js";
import type { Locale } from "@mfm/mfm/shared/schemas.js";
import { slugify } from "@mfm/mfm/shared/slug.js";
import type { CategoryBody, CategoryPatch, TagBody } from "../validation/taxonomy.schema.js";

export interface TermLocale {
  name: string;
  slug: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
}
export interface Category {
  id: string;
  mediaId: string | null;
  position: number;
  locales: Partial<Record<Locale, TermLocale>>;
  articleCount: number;
}
export interface Tag {
  id: string;
  locales: Partial<Record<Locale, TermLocale>>;
  articleCount: number;
}

/** Categories and tags: localized names and slugs, soft deletion, audited changes. */
@Injectable()
export class TaxonomyService {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  // ─── Categories ───────────────────────────────────────────────────────────
  listCategories(): Promise<Category[]> {
    return readInTenant(async () => {
      const rows = await mfmDb().selectFrom("mfm_categories").selectAll().where("deleted_at", "is", null).orderBy("position").orderBy("created_at").execute();
      if (!rows.length) return [];
      const ids = rows.map((r) => r.id);
      const locales = await mfmDb().selectFrom("mfm_category_locales").selectAll().where("category_id", "in", ids).execute();
      const counts = await mfmDb()
        .selectFrom("mfm_articles")
        .select(["category_id", (eb) => eb.fn.countAll<string>().as("n")])
        .where("category_id", "in", ids)
        .where("deleted_at", "is", null)
        .groupBy("category_id")
        .execute();
      return rows.map((r) => ({
        id: r.id,
        mediaId: r.media_id,
        position: r.position,
        locales: Object.fromEntries(
          locales
            .filter((l) => l.category_id === r.id)
            .map((l) => [l.locale, { name: l.name, slug: l.slug, description: l.description, seoTitle: l.seo_title, seoDescription: l.seo_description }]),
        ),
        articleCount: Number(counts.find((c) => c.category_id === r.id)?.n ?? 0),
      }));
    });
  }

  async getCategory(id: string): Promise<Category> {
    const found = (await this.listCategories()).find((c) => c.id === id);
    if (!found) throw NotFound("mfm.category.not_found", "Category not found.");
    return found;
  }

  async createCategory(body: CategoryBody, actorId: string): Promise<Category> {
    const id = mfmId("cat");
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          const org = requireOrganizationId();
          await mfmDb()
            .insertInto("mfm_categories")
            .values({ id, organization_id: org, media_id: body.mediaId ?? null, position: body.position ?? 0, created_by: actorId })
            .execute();
          await this.writeCategoryLocales(id, body.locales);
          await syncMediaUsage("category", id, [body.mediaId]);
          await this.audit.record({ actorId, action: "mfm.category.created", resourceType: "mfm_category", resourceId: id, after: body });
        }),
      SLUG_CONFLICTS,
    );
    return this.getCategory(id);
  }

  async updateCategory(id: string, patch: CategoryPatch, actorId: string): Promise<Category> {
    const before = await this.getCategory(id);
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          if (patch.mediaId !== undefined || patch.position !== undefined) {
            await mfmDb()
              .updateTable("mfm_categories")
              .set({ ...(patch.mediaId !== undefined ? { media_id: patch.mediaId } : {}), ...(patch.position !== undefined ? { position: patch.position } : {}) })
              .where("id", "=", id)
              .execute();
          }
          if (patch.locales) await this.writeCategoryLocales(id, patch.locales);
          if (patch.mediaId !== undefined) await syncMediaUsage("category", id, [patch.mediaId]);
          await this.audit.record({ actorId, action: "mfm.category.updated", resourceType: "mfm_category", resourceId: id, before, after: patch });
        }),
      SLUG_CONFLICTS,
    );
    return this.getCategory(id);
  }

  async deleteCategory(id: string, actorId: string): Promise<void> {
    const before = await this.getCategory(id);
    if (before.articleCount > 0) {
      throw Conflict("mfm.category.in_use", `This category is used by ${before.articleCount} article(s). Move them first.`);
    }
    await this.uow.transaction(async () => {
      await mfmDb().updateTable("mfm_categories").set({ deleted_at: new Date() }).where("id", "=", id).execute();
      // Free the slugs so a new category can reuse them.
      await mfmDb().deleteFrom("mfm_category_locales").where("category_id", "=", id).execute();
      await syncMediaUsage("category", id, []);
      await this.audit.record({ actorId, action: "mfm.category.deleted", resourceType: "mfm_category", resourceId: id, before });
    });
  }

  // ─── Tags ─────────────────────────────────────────────────────────────────
  listTags(): Promise<Tag[]> {
    return readInTenant(async () => {
      const rows = await mfmDb().selectFrom("mfm_tags").select("id").where("deleted_at", "is", null).orderBy("created_at").execute();
      if (!rows.length) return [];
      const ids = rows.map((r) => r.id);
      const locales = await mfmDb().selectFrom("mfm_tag_locales").selectAll().where("tag_id", "in", ids).execute();
      const counts = await mfmDb()
        .selectFrom("mfm_article_tags as t")
        .innerJoin("mfm_articles as a", "a.id", "t.article_id")
        .select(["t.tag_id", (eb) => eb.fn.countAll<string>().as("n")])
        .where("t.tag_id", "in", ids)
        .where("a.deleted_at", "is", null)
        .groupBy("t.tag_id")
        .execute();
      return rows.map((r) => ({
        id: r.id,
        locales: Object.fromEntries(locales.filter((l) => l.tag_id === r.id).map((l) => [l.locale, { name: l.name, slug: l.slug }])),
        articleCount: Number(counts.find((c) => c.tag_id === r.id)?.n ?? 0),
      }));
    });
  }

  async getTag(id: string): Promise<Tag> {
    const found = (await this.listTags()).find((t) => t.id === id);
    if (!found) throw NotFound("mfm.tag.not_found", "Tag not found.");
    return found;
  }

  async createTag(body: TagBody, actorId: string): Promise<Tag> {
    const id = mfmId("tag");
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          await mfmDb().insertInto("mfm_tags").values({ id, organization_id: requireOrganizationId(), created_by: actorId }).execute();
          await this.writeTagLocales(id, body.locales);
          await this.audit.record({ actorId, action: "mfm.tag.created", resourceType: "mfm_tag", resourceId: id, after: body });
        }),
      SLUG_CONFLICTS,
    );
    return this.getTag(id);
  }

  async updateTag(id: string, body: TagBody, actorId: string): Promise<Tag> {
    const before = await this.getTag(id);
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          await this.writeTagLocales(id, body.locales);
          await this.audit.record({ actorId, action: "mfm.tag.updated", resourceType: "mfm_tag", resourceId: id, before, after: body });
        }),
      SLUG_CONFLICTS,
    );
    return this.getTag(id);
  }

  async deleteTag(id: string, actorId: string): Promise<void> {
    const before = await this.getTag(id);
    await this.uow.transaction(async () => {
      await mfmDb().updateTable("mfm_tags").set({ deleted_at: new Date() }).where("id", "=", id).execute();
      await mfmDb().deleteFrom("mfm_tag_locales").where("tag_id", "=", id).execute();
      await mfmDb().deleteFrom("mfm_article_tags").where("tag_id", "=", id).execute();
      await this.audit.record({ actorId, action: "mfm.tag.deleted", resourceType: "mfm_tag", resourceId: id, before });
    });
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────
  private async writeCategoryLocales(id: string, locales: CategoryBody["locales"]): Promise<void> {
    const org = requireOrganizationId();
    for (const loc of ["en", "ar"] as const) {
      const l = locales[loc];
      if (!l) continue;
      const row = {
        organization_id: org,
        category_id: id,
        locale: loc,
        name: l.name,
        slug: l.slug ?? slugify(l.name),
        description: l.description ?? null,
        seo_title: l.seoTitle ?? null,
        seo_description: l.seoDescription ?? null,
      };
      await mfmDb()
        .insertInto("mfm_category_locales")
        .values(row)
        .onConflict((oc) => oc.columns(["category_id", "locale"]).doUpdateSet({ name: row.name, slug: row.slug, description: row.description, seo_title: row.seo_title, seo_description: row.seo_description }))
        .execute();
    }
  }

  private async writeTagLocales(id: string, locales: TagBody["locales"]): Promise<void> {
    const org = requireOrganizationId();
    for (const loc of ["en", "ar"] as const) {
      const l = locales[loc];
      if (!l) continue;
      const slug = l.slug ?? slugify(l.name);
      await mfmDb()
        .insertInto("mfm_tag_locales")
        .values({ organization_id: org, tag_id: id, locale: loc, name: l.name, slug })
        .onConflict((oc) => oc.columns(["tag_id", "locale"]).doUpdateSet({ name: l.name, slug }))
        .execute();
    }
  }
}
