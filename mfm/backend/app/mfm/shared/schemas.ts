import { z } from "zod";
import { hasArabic, isValidSlug, slugify } from "./slug.js";

/** Shared Zod pieces for MFM's localized content. */

export const localeSchema = z.enum(["en", "ar"]);
export type Locale = z.infer<typeof localeSchema>;
export const LOCALES: readonly Locale[] = ["en", "ar"];

export const robotsSchema = z.enum(["index,follow", "noindex,follow", "index,nofollow", "noindex,nofollow"]);

/** An http(s) URL for canonical links: absolute, no credentials, no script schemes. */
export const absoluteUrl = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((v) => /^https?:\/\//i.test(v) && !new URL(v).username, "Use a full https:// URL");

/** Accepts any text and normalizes it to a valid slug, or fails if nothing usable is left. */
export const slugSchema = z
  .string()
  .trim()
  .max(160)
  .transform((s) => slugify(s))
  .refine((s) => isValidSlug(s), "Use letters, numbers and single hyphens");

export const mediaRef = z.string().min(1).max(64);

/** SEO and Open Graph fields, the same on articles and pages. */
export const seoFields = {
  seoTitle: z.string().trim().max(70).nullish(),
  seoDescription: z.string().trim().max(170).nullish(),
  ogTitle: z.string().trim().max(95).nullish(),
  ogDescription: z.string().trim().max(200).nullish(),
  ogMediaId: mediaRef.nullish(),
  canonicalUrl: absoluteUrl.nullish(),
  robots: robotsSchema.optional(),
};

/**
 * Guard against the classic bilingual mistake: Arabic typed into an English field. Arabic fields
 * may contain Latin brand names (MFM, PR Circle, Gen Z), so only the English direction is strict.
 */
export function noArabicIn(fields: string[]) {
  return (value: Record<string, unknown>, ctx: z.RefinementCtx) => {
    for (const f of fields) {
      const v = value[f];
      if (typeof v === "string" && hasArabic(v)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [f], message: "This English field contains Arabic text" });
      }
    }
  };
}

export const paginationQuery = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
