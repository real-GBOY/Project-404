import { z } from "zod";
import { noArabicIn, seoFields } from "@mfm/mfm/shared/schemas.js";
import { SECTION_TYPES } from "../domain/sections.js";

const pageLocale = z
  .object({
    title: z.string().trim().min(1).max(200),
    /** Empty for the home page; otherwise normalized to a slug by the service. */
    slug: z.string().trim().max(160).optional(),
    ...seoFields,
  })
  .strict();

const locales = z
  .object({
    en: pageLocale.superRefine(noArabicIn(["title", "seoTitle", "seoDescription", "ogTitle", "ogDescription"])).optional(),
    ar: pageLocale.optional(),
  })
  .strict();

export const createPageSchema = z
  .object({
    key: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens")
      .max(60),
    internalTitle: z.string().trim().min(1).max(200),
    locales: locales.refine((l) => l.en || l.ar, "Give at least one language"),
  })
  .strict();

export const updatePageSchema = z
  .object({
    internalTitle: z.string().trim().min(1).max(200).optional(),
    locales: locales.optional(),
    removeLocales: z.array(z.enum(["en", "ar"])).max(2).optional(),
    saveRevision: z.boolean().optional(),
  })
  .strict();

export const sectionsSchema = z
  .object({
    sections: z
      .array(
        z
          .object({
            type: z.enum(SECTION_TYPES as [string, ...string[]]),
            visible: z.boolean().optional(),
            variant: z
              .string()
              .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
              .max(40)
              .optional(),
            content: z.record(z.unknown()),
          })
          .strict(),
      )
      .max(40),
  })
  .strict();

export const pageTransitionSchema = z
  .object({
    scheduledAt: z.coerce.date().nullish(),
    note: z.string().trim().max(2000).nullish(),
  })
  .strict();

export type CreatePageBody = z.infer<typeof createPageSchema>;
export type UpdatePageBody = z.infer<typeof updatePageSchema>;
export type SectionsBody = z.infer<typeof sectionsSchema>;
export type PageTransitionBody = z.infer<typeof pageTransitionSchema>;
export type PageLocaleInput = z.infer<typeof pageLocale>;
