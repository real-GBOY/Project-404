import { z } from "zod";
import { richDocSchema } from "@mfm/mfm/shared/rich-text.js";
import { mediaRef, noArabicIn, paginationQuery, seoFields, slugSchema } from "@mfm/mfm/shared/schemas.js";
import { ARTICLE_STATUSES } from "../domain/workflow.js";

const articleLocale = z
  .object({
    title: z.string().trim().min(1).max(200),
    slug: slugSchema.optional(),
    excerpt: z.string().trim().max(400).nullish(),
    body: richDocSchema.optional(),
    ...seoFields,
  })
  .strict();

const locales = z
  .object({
    en: articleLocale.superRefine(noArabicIn(["title", "excerpt", "seoTitle", "seoDescription", "ogTitle", "ogDescription"])).optional(),
    ar: articleLocale.optional(),
  })
  .strict();

const fields = {
  internalTitle: z.string().trim().min(1).max(200),
  categoryId: z.string().min(1).max(64).nullish(),
  featuredMediaId: mediaRef.nullish(),
  featured: z.boolean().optional(),
  tagIds: z.array(z.string().min(1).max(64)).max(30).optional(),
};

export const createArticleSchema = z
  .object({ ...fields, locales: locales.refine((l) => l.en || l.ar, "Write at least one language") })
  .strict();

export const updateArticleSchema = z
  .object({
    ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])),
    locales: locales.optional(),
    /** Remove a language entirely. */
    removeLocales: z.array(z.enum(["en", "ar"])).max(2).optional(),
    /** Keep this save as a named revision in the history (meaningful saves, not every keystroke). */
    saveRevision: z.boolean().optional(),
  })
  .strict();

export const transitionSchema = z
  .object({
    note: z.string().trim().max(2000).nullish(),
    scheduledAt: z.coerce.date().nullish(),
  })
  .strict();

export const listArticlesQuery = z
  .object({
    status: z.enum(ARTICLE_STATUSES).optional(),
    q: z.string().trim().max(120).optional(),
    categoryId: z.string().max(64).optional(),
    tagId: z.string().max(64).optional(),
    mine: z.enum(["true", "false"]).optional(),
    live: z.enum(["true", "false"]).optional(),
    ...paginationQuery,
  })
  .strict();

export type CreateArticleBody = z.infer<typeof createArticleSchema>;
export type UpdateArticleBody = {
  internalTitle?: string;
  categoryId?: string | null;
  featuredMediaId?: string | null;
  featured?: boolean;
  tagIds?: string[];
  locales?: z.infer<typeof locales>;
  removeLocales?: ("en" | "ar")[];
  saveRevision?: boolean;
};
export type ArticleLocaleInput = z.infer<typeof articleLocale>;
export type TransitionBody = z.infer<typeof transitionSchema>;
export type ListArticlesQuery = z.infer<typeof listArticlesQuery>;
