import { z } from "zod";
import { paginationQuery } from "@mfm/mfm/shared/schemas.js";

/** v1 allow-list, mirrored by the mfm_media_mime_check constraint. SVG waits for a sanitizer. */
export const MEDIA_TYPES = {
  "image/jpeg": { kind: "image", maxBytes: 10 * 1024 * 1024 },
  "image/png": { kind: "image", maxBytes: 10 * 1024 * 1024 },
  "image/webp": { kind: "image", maxBytes: 10 * 1024 * 1024 },
  "application/pdf": { kind: "document", maxBytes: 25 * 1024 * 1024 },
} as const;
export type MediaMime = keyof typeof MEDIA_TYPES;
const mime = z.enum(Object.keys(MEDIA_TYPES) as [MediaMime, ...MediaMime[]]);

const folder = z
  .string()
  .trim()
  .max(80)
  .regex(/^[\p{L}\p{N} _-]*$/u, "Folder names use letters, numbers, spaces, - and _");

export const beginUploadSchema = z
  .object({
    originalName: z.string().trim().min(1).max(200),
    contentType: mime,
    byteSize: z.number().int().positive(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const max = MEDIA_TYPES[v.contentType].maxBytes;
    if (v.byteSize > max) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["byteSize"], message: `Files of this type can be up to ${Math.round(max / 1024 / 1024)} MB` });
  });

const meta = {
  altEn: z.string().trim().max(300).nullish(),
  altAr: z.string().trim().max(300).nullish(),
  captionEn: z.string().trim().max(500).nullish(),
  captionAr: z.string().trim().max(500).nullish(),
  attribution: z.string().trim().max(200).nullish(),
  folder: folder.optional(),
};

export const registerMediaSchema = z
  .object({
    fileId: z.string().min(1).max(64),
    width: z.number().int().positive().max(20_000).nullish(),
    height: z.number().int().positive().max(20_000).nullish(),
    ...meta,
  })
  .strict()
  .refine((v) => (v.width == null) === (v.height == null), "Give both width and height, or neither");

export const updateMediaSchema = z.object(meta).strict();

export const listMediaQuery = z
  .object({
    kind: z.enum(["image", "document"]).optional(),
    folder: folder.optional(),
    q: z.string().trim().max(120).optional(),
    unused: z.enum(["true", "false"]).optional(),
    ...paginationQuery,
  })
  .strict();

export type BeginUploadBody = z.infer<typeof beginUploadSchema>;
export type RegisterMediaBody = z.infer<typeof registerMediaSchema>;
export type UpdateMediaBody = z.infer<typeof updateMediaSchema>;
export type ListMediaQuery = z.infer<typeof listMediaQuery>;
