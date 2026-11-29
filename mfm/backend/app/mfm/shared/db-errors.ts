import { Conflict, ValidationError } from "@core/kernel/errors.js";

/**
 * Turn the database's own guarantees into clean API errors: a unique violation becomes a 409 with
 * a useful code, a CHECK violation a 400. Everything else is rethrown untouched (500, logged).
 */
export async function mapDbErrors<T>(fn: () => Promise<T>, conflicts: Record<string, { code: string; message: string }> = {}): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const e = err as { code?: string; constraint?: string };
    if (e.code === "23505") {
      const hit = (e.constraint && conflicts[e.constraint]) || { code: "mfm.conflict", message: "That value is already in use." };
      throw Conflict(hit.code, hit.message);
    }
    if (e.code === "23514") throw ValidationError("mfm.invalid", "Some values are not allowed.", { constraint: e.constraint });
    if (e.code === "23503") {
      // A reference to something that does not exist in this organization (composite tenant FKs
      // make another tenant's ids look exactly like missing ones, which is the point).
      const c = e.constraint ?? "";
      if (c.includes("media")) throw ValidationError("mfm.media.not_found", "Some media no longer exists in the library.");
      if (c.includes("category")) throw ValidationError("mfm.category.not_found", "That category does not exist.");
      if (c.includes("tag")) throw ValidationError("mfm.tag.not_found", "One of the tags does not exist.");
      throw ValidationError("mfm.reference_not_found", "Something this refers to does not exist.");
    }
    throw err;
  }
}

export const SLUG_CONFLICTS = {
  mfm_category_locales_slug_uq: { code: "mfm.category.slug_taken", message: "Another category already uses this slug." },
  mfm_tag_locales_slug_uq: { code: "mfm.tag.slug_taken", message: "Another tag already uses this slug." },
  mfm_article_locales_slug_uq: { code: "mfm.article.slug_taken", message: "Another article already uses this slug in this language." },
  mfm_page_locales_slug_uq: { code: "mfm.page.slug_taken", message: "Another page already uses this slug in this language." },
  mfm_pages_org_key_uq: { code: "mfm.page.key_taken", message: "A page with this key already exists." },
};
