import { Inject, Injectable } from "@nestjs/common";
import type { IAuditLogger, IFileStorage } from "@core/contracts/index.js";
import { readInTenant, type UnitOfWork } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import { requireOrganizationId } from "@core/kernel/tenant.js";
import { AUDIT_LOGGER, FILE_STORAGE, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import { mfmDb } from "@mfm/mfm/db/executor.js";
import { RateLimiter, RULES } from "@mfm/mfm/auth/rate-limiter.js";
import { mfmId } from "@mfm/mfm/shared/ids.js";
import type { Paged } from "@mfm/mfm/shared/schemas.js";
import { MEDIA_TYPES, type BeginUploadBody, type ListMediaQuery, type MediaMime, type RegisterMediaBody, type UpdateMediaBody } from "../validation/media.schema.js";

export interface MediaItem {
  id: string;
  fileId: string;
  kind: "image" | "document";
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  altEn: string | null;
  altAr: string | null;
  captionEn: string | null;
  captionAr: string | null;
  attribution: string | null;
  folder: string;
  uploadedBy: string;
  createdAt: Date;
  usageCount: number;
}

/**
 * The media library. Bytes go straight from the browser to R2 through Core's presigned uploads
 * (R2 credentials never reach the browser); this service validates type and size against MFM's
 * allow-list, confirms the object actually landed, and keeps the library metadata (bilingual alt
 * text, captions, folders). Deleting checks usage first, so nothing in use can disappear.
 */
@Injectable()
export class MediaService {
  constructor(
    @Inject(FILE_STORAGE) private readonly files: IFileStorage,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    private readonly limiter: RateLimiter,
  ) {}

  /** Step 1: get a short-lived URL to PUT the file to. */
  async beginUpload(body: BeginUploadBody, actorId: string) {
    await this.limiter.enforce([{ rule: RULES.uploadByUser, subject: actorId }]);
    return this.files.createUpload({
      originalName: body.originalName,
      contentType: body.contentType,
      byteSize: body.byteSize,
      ownerId: actorId,
      visibility: "public",
      metadata: { source: "mfm-media" },
    });
  }

  /** Step 2: after the PUT succeeds, confirm it and add it to the library. */
  async register(body: RegisterMediaBody, actorId: string): Promise<MediaItem> {
    const file = await this.files.describe(body.fileId);
    if (file.ownerId !== actorId) throw Forbidden("mfm.media.not_your_upload", "You can only add files you uploaded.");
    const type = MEDIA_TYPES[file.contentType as MediaMime];
    if (!type) throw ValidationError("mfm.media.type_not_allowed", "This file type is not allowed in the media library.");
    const stored = await this.files.confirmUpload(body.fileId);
    if (stored.byteSize > type.maxBytes) throw ValidationError("mfm.media.too_large", "This file is larger than allowed for its type.");
    if (type.kind === "image" && (body.width == null || body.height == null)) throw ValidationError("mfm.media.dimensions_required", "Images need their width and height.");

    const id = mfmId("med");
    await this.uow.transaction(async () => {
      const existing = await mfmDb().selectFrom("mfm_media").select("id").where("file_id", "=", body.fileId).executeTakeFirst();
      if (existing) throw Conflict("mfm.media.already_registered", "This file is already in the library.");
      await mfmDb()
        .insertInto("mfm_media")
        .values({
          id,
          organization_id: requireOrganizationId(),
          file_id: body.fileId,
          kind: type.kind,
          mime_type: file.contentType,
          byte_size: String(stored.byteSize),
          width: type.kind === "image" ? (body.width ?? null) : null,
          height: type.kind === "image" ? (body.height ?? null) : null,
          alt_en: body.altEn ?? null,
          alt_ar: body.altAr ?? null,
          caption_en: body.captionEn ?? null,
          caption_ar: body.captionAr ?? null,
          attribution: body.attribution ?? null,
          folder: body.folder ?? "",
          uploaded_by: actorId,
        })
        .execute();
      await this.audit.record({ actorId, action: "mfm.media.uploaded", resourceType: "mfm_media", resourceId: id, metadata: { fileId: body.fileId, mimeType: file.contentType, byteSize: stored.byteSize } });
    });
    return this.get(id);
  }

  list(q: ListMediaQuery): Promise<Paged<MediaItem>> {
    return readInTenant(async () => {
      let base = mfmDb().selectFrom("mfm_media as m").where("m.deleted_at", "is", null);
      if (q.kind) base = base.where("m.kind", "=", q.kind);
      if (q.folder !== undefined) base = base.where("m.folder", "=", q.folder);
      if (q.q) {
        const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        base = base.where((eb) => eb.or([eb("m.alt_en", "ilike", like), eb("m.alt_ar", "ilike", like), eb("m.caption_en", "ilike", like), eb("m.caption_ar", "ilike", like), eb("m.folder", "ilike", like)]));
      }
      if (q.unused === "true") base = base.where((eb) => eb.not(eb.exists(eb.selectFrom("mfm_media_usages as u").select("u.media_id").whereRef("u.media_id", "=", "m.id"))));
      const total = await base.select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
      const rows = await base
        .selectAll("m")
        .select((eb) => eb.selectFrom("mfm_media_usages as u").select(eb.fn.countAll<string>().as("c")).whereRef("u.media_id", "=", "m.id").as("usage_count"))
        .orderBy("m.created_at", "desc")
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize)
        .execute();
      return { items: rows.map(toItem), page: q.page, pageSize: q.pageSize, total: Number(total.n) };
    });
  }

  get(id: string): Promise<MediaItem> {
    return readInTenant(async () => {
      const r = await mfmDb()
        .selectFrom("mfm_media as m")
        .selectAll("m")
        .select((eb) => eb.selectFrom("mfm_media_usages as u").select(eb.fn.countAll<string>().as("c")).whereRef("u.media_id", "=", "m.id").as("usage_count"))
        .where("m.id", "=", id)
        .where("m.deleted_at", "is", null)
        .executeTakeFirst();
      if (!r) throw NotFound("mfm.media.not_found", "Media not found.");
      return toItem(r);
    });
  }

  /** Where a media item is used, so the library can show it and explain a refused delete. */
  usages(id: string) {
    return readInTenant(async () => {
      await this.get(id);
      return mfmDb().selectFrom("mfm_media_usages").select(["owner_type as ownerType", "owner_id as ownerId"]).where("media_id", "=", id).execute();
    });
  }

  /**
   * A URL to view the file. R2 gives a direct (public or short-lived signed) https URL. Core's
   * local development driver returns a path with no route behind it, so for local files MFM
   * serves the bytes itself through `/api/mfm/media/:id/content` (same permission as this call).
   */
  async url(id: string): Promise<{ url: string }> {
    const item = await this.get(id);
    const url = await this.files.getUrl({ id: item.fileId });
    return { url: /^https?:\/\//i.test(url) ? url : `/api/mfm/media/${encodeURIComponent(id)}/content` };
  }

  /** The file's bytes, for the local development driver (see `url`). */
  async content(id: string): Promise<{ content: Buffer; mimeType: string }> {
    const item = await this.get(id);
    const { content } = await this.files.getContent({ id: item.fileId });
    return { content, mimeType: item.mimeType };
  }

  async update(id: string, body: UpdateMediaBody, actorId: string): Promise<MediaItem> {
    await this.uow.transaction(async () => {
      const before = await mfmDb().selectFrom("mfm_media").selectAll().where("id", "=", id).where("deleted_at", "is", null).forUpdate().executeTakeFirst();
      if (!before) throw NotFound("mfm.media.not_found", "Media not found.");
      const set = {
        ...(body.altEn !== undefined ? { alt_en: body.altEn } : {}),
        ...(body.altAr !== undefined ? { alt_ar: body.altAr } : {}),
        ...(body.captionEn !== undefined ? { caption_en: body.captionEn } : {}),
        ...(body.captionAr !== undefined ? { caption_ar: body.captionAr } : {}),
        ...(body.attribution !== undefined ? { attribution: body.attribution } : {}),
        ...(body.folder !== undefined ? { folder: body.folder } : {}),
      };
      if (Object.keys(set).length) await mfmDb().updateTable("mfm_media").set(set).where("id", "=", id).execute();
      await this.audit.record({ actorId, action: "mfm.media.updated", resourceType: "mfm_media", resourceId: id, metadata: { fields: Object.keys(body) } });
    });
    return this.get(id);
  }

  async remove(id: string, actorId: string): Promise<void> {
    const item = await this.uow.transaction(async () => {
      const row = await mfmDb().selectFrom("mfm_media").selectAll().where("id", "=", id).where("deleted_at", "is", null).forUpdate().executeTakeFirst();
      if (!row) throw NotFound("mfm.media.not_found", "Media not found.");
      const used = await mfmDb().selectFrom("mfm_media_usages").select(["owner_type", "owner_id"]).where("media_id", "=", id).execute();
      if (used.length) throw Conflict("mfm.media.in_use", `This file is used in ${used.length} place(s). Remove it there first.`, { usages: used });
      await mfmDb().updateTable("mfm_media").set({ deleted_at: new Date() }).where("id", "=", id).execute();
      await this.audit.record({ actorId, action: "mfm.media.deleted", resourceType: "mfm_media", resourceId: id, before: { fileId: row.file_id, mimeType: row.mime_type } });
      return row;
    });
    // Remove the bytes after the metadata commit; Core soft-deletes its row and deletes the object.
    await this.files.delete({ id: item.file_id });
  }
}

function toItem(r: {
  id: string;
  file_id: string;
  kind: string;
  mime_type: string;
  byte_size: string | number | bigint;
  width: number | null;
  height: number | null;
  alt_en: string | null;
  alt_ar: string | null;
  caption_en: string | null;
  caption_ar: string | null;
  attribution: string | null;
  folder: string;
  uploaded_by: string;
  created_at: Date;
  usage_count: string | number | null;
}): MediaItem {
  return {
    id: r.id,
    fileId: r.file_id,
    kind: r.kind as MediaItem["kind"],
    mimeType: r.mime_type,
    byteSize: Number(r.byte_size),
    width: r.width,
    height: r.height,
    altEn: r.alt_en,
    altAr: r.alt_ar,
    captionEn: r.caption_en,
    captionAr: r.caption_ar,
    attribution: r.attribution,
    folder: r.folder,
    uploadedBy: r.uploaded_by,
    createdAt: r.created_at,
    usageCount: Number(r.usage_count ?? 0),
  };
}
