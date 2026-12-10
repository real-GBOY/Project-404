import { ValidationError } from "@core/kernel/errors.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";

export type MediaOwner = "article" | "page" | "category";

/**
 * Records which media an article, page or category uses, so the media library can refuse to
 * delete anything still referenced. Called inside the owner's save transaction. Ids that do not
 * exist in this organization (or were deleted) fail with a validation error, never a 500.
 */
export async function syncMediaUsage(ownerType: MediaOwner, ownerId: string, mediaIds: Iterable<string | null | undefined>): Promise<void> {
  const org = requireOrganizationId();
  const ids = [...new Set([...mediaIds].filter((x): x is string => typeof x === "string" && x.length > 0))];
  if (ids.length) {
    const found = await mfmDb().selectFrom("mfm_media").select("id").where("id", "in", ids).where("deleted_at", "is", null).execute();
    const missing = ids.filter((id) => !found.some((f) => f.id === id));
    if (missing.length) throw ValidationError("mfm.media.not_found", "Some media no longer exists in the library.", { missing });
  }
  await mfmDb().deleteFrom("mfm_media_usages").where("owner_type", "=", ownerType).where("owner_id", "=", ownerId).execute();
  if (ids.length) {
    await mfmDb()
      .insertInto("mfm_media_usages")
      .values(ids.map((media_id) => ({ organization_id: org, media_id, owner_type: ownerType, owner_id: ownerId })))
      .execute();
  }
}
