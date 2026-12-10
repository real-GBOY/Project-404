import { z } from "zod";
import { mediaRef, noArabicIn, slugSchema } from "@mfm/mfm/shared/schemas.js";

const localeBase = {
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
};
const categoryLocaleBase = {
  ...localeBase,
  description: z.string().trim().max(500).nullish(),
  seoTitle: z.string().trim().max(70).nullish(),
  seoDescription: z.string().trim().max(170).nullish(),
};

const locales = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({
      en: z.object(shape).strict().superRefine(noArabicIn(["name", "description", "seoTitle", "seoDescription"])).optional(),
      ar: z.object(shape).strict().optional(),
    })
    .strict()
    .refine((l) => l.en || l.ar, "Give at least one language");

export const createCategorySchema = z.object({ locales: locales(categoryLocaleBase), mediaId: mediaRef.nullish(), position: z.number().int().min(0).max(10_000).optional() }).strict();
export const updateCategorySchema = createCategorySchema.partial().strict();
export const createTagSchema = z.object({ locales: locales(localeBase) }).strict();
export const updateTagSchema = createTagSchema;

export type CategoryBody = z.infer<typeof createCategorySchema>;
export type CategoryPatch = z.infer<typeof updateCategorySchema>;
export type TagBody = z.infer<typeof createTagSchema>;
