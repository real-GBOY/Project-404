import { z } from "zod";

/**
 * The controlled page builder: 13 typed section schemas. CMS users compose pages from these and
 * fill their content; the public website owns how each type looks (the `variant` picks one of the
 * looks the site supports). There is no free-form HTML or script anywhere in a section: text is
 * plain strings or the article editor's structured rich-text JSON, links are validated URLs or
 * site paths, images are media-library ids.
 *
 * Stored in mfm_page_sections.content as `{ config, en, ar }`: `config` holds language-neutral
 * settings (media ids, links, counts), `en` / `ar` hold the localized text. A locale may be absent
 * while a page is being drafted; publishing requires every locale the page is published in.
 */

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).optional();
const mediaId = z.string().min(1).max(64);
/** Absolute https URL, mailto/tel, or a site-relative path. Never javascript: or data:. */
const href = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^(https:\/\/|mailto:|tel:|\/(?![/\\]))/i.test(v), "Use an https:// link, mailto:, tel: or a /path");
/** The article editor's ProseMirror/TipTap document. Rendering sanitizes it; here we check the shape. */
const richDoc = z.object({ type: z.literal("doc"), content: z.array(z.unknown()).max(500) });
const cta = z.object({ label: text(60), href }).optional();

const localized = <L extends z.ZodRawShape>(shape: L) => z.object(shape).strict();

export const SECTION_SCHEMAS = {
  hero: {
    config: z.object({ mediaId: mediaId.optional(), ctaHref: href.optional() }).strict(),
    locale: localized({ eyebrow: optText(80), title: text(160), subtitle: optText(400), ctaLabel: optText(60) }),
  },
  rich_text: {
    config: z.object({}).strict(),
    locale: localized({ heading: optText(160), body: richDoc }),
  },
  image_text: {
    config: z.object({ mediaId, imageSide: z.enum(["start", "end"]).default("start") }).strict(),
    locale: localized({ heading: text(160), body: richDoc, cta }),
  },
  statistics: {
    config: z.object({}).strict(),
    locale: localized({
      heading: optText(160),
      items: z.array(z.object({ value: text(24), label: text(80) }).strict()).min(1).max(8),
    }),
  },
  services_grid: {
    config: z.object({}).strict(),
    locale: localized({
      heading: optText(160),
      items: z.array(z.object({ title: text(100), text: optText(300), href: href.optional() }).strict()).min(1).max(24),
    }),
  },
  team_members: {
    config: z.object({ members: z.array(z.object({ mediaId: mediaId.optional() }).strict()).max(40) }).strict(),
    locale: localized({
      heading: optText(160),
      members: z.array(z.object({ name: text(100), role: text(100), bio: optText(600) }).strict()).max(40),
    }),
  },
  testimonials: {
    config: z.object({}).strict(),
    locale: localized({
      items: z.array(z.object({ quote: text(600), author: text(100), role: optText(120) }).strict()).min(1).max(12),
    }),
  },
  case_studies: {
    config: z.object({ articleIds: z.array(z.string().min(1).max(64)).max(12) }).strict(),
    locale: localized({ heading: optText(160) }),
  },
  logo_wall: {
    config: z.object({ logos: z.array(z.object({ mediaId, href: href.optional() }).strict()).min(1).max(40) }).strict(),
    locale: localized({ heading: optText(160) }),
  },
  cta: {
    config: z.object({ href }).strict(),
    locale: localized({ title: text(160), text: optText(300), label: text(60) }),
  },
  faq: {
    config: z.object({}).strict(),
    locale: localized({
      heading: optText(160),
      items: z.array(z.object({ question: text(240), answer: text(1500) }).strict()).min(1).max(30),
    }),
  },
  media_gallery: {
    config: z.object({ items: z.array(z.object({ mediaId }).strict()).min(1).max(60) }).strict(),
    locale: localized({ heading: optText(160) }),
  },
  contact_info: {
    config: z
      .object({ email: z.string().email().optional(), phone: optText(40), mapHref: href.optional() })
      .strict(),
    locale: localized({ heading: optText(160), address: optText(300), hours: optText(160) }),
  },
} as const;

export type SectionType = keyof typeof SECTION_SCHEMAS;
export const SECTION_TYPES = Object.keys(SECTION_SCHEMAS) as SectionType[];
export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export interface SectionContent {
  config: unknown;
  en?: unknown;
  ar?: unknown;
}

export type SectionCheck =
  | { ok: true; content: { config: unknown; en?: unknown; ar?: unknown } }
  | { ok: false; issues: { path: string; message: string }[] };

/**
 * Validate one section's content for its type. `requiredLocales` is empty while drafting and the
 * page's published locales when publishing, so drafts can be saved half-written but never published that way.
 */
export function validateSection(type: string, content: unknown, requiredLocales: readonly Locale[] = []): SectionCheck {
  const schema = (SECTION_SCHEMAS as Record<string, (typeof SECTION_SCHEMAS)[SectionType] | undefined>)[type];
  if (!schema) return { ok: false, issues: [{ path: "type", message: `Unknown section type "${type}"` }] };

  const issues: { path: string; message: string }[] = [];
  const raw = (content ?? {}) as Record<string, unknown>;
  const extra = Object.keys(raw).filter((k) => k !== "config" && !LOCALES.includes(k as Locale));
  for (const k of extra) issues.push({ path: k, message: "Unexpected key" });

  const config = schema.config.safeParse(raw.config ?? {});
  if (!config.success) for (const i of config.error.issues) issues.push({ path: ["config", ...i.path].join("."), message: i.message });

  const out: { config: unknown; en?: unknown; ar?: unknown } = { config: config.success ? config.data : undefined };
  for (const loc of LOCALES) {
    if (raw[loc] === undefined) {
      if (requiredLocales.includes(loc)) issues.push({ path: loc, message: `Missing ${loc === "ar" ? "Arabic" : "English"} content` });
      continue;
    }
    const parsed = schema.locale.safeParse(raw[loc]);
    if (parsed.success) out[loc] = parsed.data;
    else for (const i of parsed.error.issues) issues.push({ path: [loc, ...i.path].join("."), message: i.message });
  }
  return issues.length ? { ok: false, issues } : { ok: true, content: out };
}
