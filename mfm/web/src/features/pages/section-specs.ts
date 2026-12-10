/**
 * Form descriptions for the 13 page-section types. They mirror the server's Zod schemas
 * (mfm/backend app/mfm/pages/domain/sections.ts), which remain the authority: anything the form
 * gets wrong is rejected there with a clear message.
 */

export type FieldKind = "text" | "textarea" | "rich" | "href" | "media" | "email" | "side" | "cta" | "articles";

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  max?: number;
  required?: boolean;
  hint?: string;
}

/** A repeatable list. Items can have language-neutral parts (config) and per-language parts. */
export interface ListSpec {
  key: string;
  label: string;
  itemLabel: string;
  min?: number;
  max: number;
  config?: FieldSpec[];
  locale?: FieldSpec[];
}

export interface SectionSpec {
  label: string;
  description: string;
  config: FieldSpec[];
  locale: FieldSpec[];
  list?: ListSpec;
}

const heading: FieldSpec = { key: "heading", label: "Heading", kind: "text", max: 160 };

export const SECTION_SPECS: Record<string, SectionSpec> = {
  hero: {
    label: "Hero",
    description: "The big opening: title, short line and a call to action.",
    config: [
      { key: "mediaId", label: "Background image", kind: "media" },
      { key: "ctaHref", label: "Button link", kind: "href", hint: "e.g. /contact" },
    ],
    locale: [
      { key: "eyebrow", label: "Eyebrow", kind: "text", max: 80 },
      { key: "title", label: "Title", kind: "text", max: 160, required: true },
      { key: "subtitle", label: "Subtitle", kind: "textarea", max: 400 },
      { key: "ctaLabel", label: "Button label", kind: "text", max: 60 },
    ],
  },
  rich_text: { label: "Text", description: "A block of formatted text.", config: [], locale: [heading, { key: "body", label: "Text", kind: "rich", required: true }] },
  image_text: {
    label: "Image and text",
    description: "An image beside a heading, text and an optional button.",
    config: [
      { key: "mediaId", label: "Image", kind: "media", required: true },
      { key: "imageSide", label: "Image position", kind: "side" },
    ],
    locale: [{ ...heading, required: true }, { key: "body", label: "Text", kind: "rich", required: true }, { key: "cta", label: "Button", kind: "cta" }],
  },
  statistics: {
    label: "Statistics",
    description: "Up to eight big numbers with labels.",
    config: [],
    locale: [heading],
    list: { key: "items", label: "Numbers", itemLabel: "Number", min: 1, max: 8, locale: [{ key: "value", label: "Value", kind: "text", max: 24, required: true }, { key: "label", label: "Label", kind: "text", max: 80, required: true }] },
  },
  services_grid: {
    label: "Services grid",
    description: "Cards for services or offerings.",
    config: [],
    locale: [heading],
    list: { key: "items", label: "Services", itemLabel: "Service", min: 1, max: 24, locale: [{ key: "title", label: "Title", kind: "text", max: 100, required: true }, { key: "text", label: "Description", kind: "textarea", max: 300 }, { key: "href", label: "Link", kind: "href" }] },
  },
  team_members: {
    label: "Team members",
    description: "People with photo, role and a short bio.",
    config: [],
    locale: [heading],
    list: { key: "members", label: "People", itemLabel: "Person", max: 40, config: [{ key: "mediaId", label: "Photo", kind: "media" }], locale: [{ key: "name", label: "Name", kind: "text", max: 100, required: true }, { key: "role", label: "Role", kind: "text", max: 100, required: true }, { key: "bio", label: "Bio", kind: "textarea", max: 600 }] },
  },
  testimonials: {
    label: "Testimonials",
    description: "Quotes from clients and partners.",
    config: [],
    locale: [],
    list: { key: "items", label: "Quotes", itemLabel: "Quote", min: 1, max: 12, locale: [{ key: "quote", label: "Quote", kind: "textarea", max: 600, required: true }, { key: "author", label: "Name", kind: "text", max: 100, required: true }, { key: "role", label: "Role or company", kind: "text", max: 120 }] },
  },
  case_studies: { label: "Case studies", description: "Highlights chosen from published articles.", config: [{ key: "articleIds", label: "Articles", kind: "articles" }], locale: [heading] },
  logo_wall: {
    label: "Logo wall",
    description: "Client or partner logos.",
    config: [],
    locale: [heading],
    list: { key: "logos", label: "Logos", itemLabel: "Logo", min: 1, max: 40, config: [{ key: "mediaId", label: "Logo", kind: "media", required: true }, { key: "href", label: "Link", kind: "href" }] },
  },
  cta: {
    label: "Call to action",
    description: "A focused invitation with one button.",
    config: [{ key: "href", label: "Button link", kind: "href", required: true }],
    locale: [{ key: "title", label: "Title", kind: "text", max: 160, required: true }, { key: "text", label: "Text", kind: "textarea", max: 300 }, { key: "label", label: "Button label", kind: "text", max: 60, required: true }],
  },
  faq: {
    label: "FAQ",
    description: "Questions and answers.",
    config: [],
    locale: [heading],
    list: { key: "items", label: "Questions", itemLabel: "Question", min: 1, max: 30, locale: [{ key: "question", label: "Question", kind: "text", max: 240, required: true }, { key: "answer", label: "Answer", kind: "textarea", max: 1500, required: true }] },
  },
  media_gallery: {
    label: "Media gallery",
    description: "A grid of images.",
    config: [],
    locale: [heading],
    list: { key: "items", label: "Images", itemLabel: "Image", min: 1, max: 60, config: [{ key: "mediaId", label: "Image", kind: "media", required: true }] },
  },
  contact_info: {
    label: "Contact information",
    description: "Email, phone, address and opening hours.",
    config: [
      { key: "email", label: "Email", kind: "email" },
      { key: "phone", label: "Phone", kind: "text", max: 40 },
      { key: "mapHref", label: "Map link", kind: "href" },
    ],
    locale: [heading, { key: "address", label: "Address", kind: "textarea", max: 300 }, { key: "hours", label: "Hours", kind: "text", max: 160 }],
  },
};

const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && (v as { type?: string }).type === "doc" && !((v as { content?: unknown[] }).content ?? []).length) || (typeof v === "object" && !Array.isArray(v) && (v as { type?: string }).type !== "doc" && Object.values(v as object).every(isEmpty));

/** Drop empty optional values (the server's schemas are strict) and empty languages. */
export function cleanContent(type: string, content: Record<string, unknown>): Record<string, unknown> {
  const spec = SECTION_SPECS[type];
  const strip = (o: Record<string, unknown> | undefined) => {
    if (!o) return undefined;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      if (Array.isArray(v)) out[k] = v.map((item) => (item && typeof item === "object" ? strip(item as Record<string, unknown>) ?? {} : item));
      else if (!isEmpty(v)) out[k] = typeof v === "string" ? v.trim() : v;
    }
    return out;
  };
  const result: Record<string, unknown> = { config: strip(content.config as Record<string, unknown>) ?? {} };
  for (const loc of ["en", "ar"] as const) {
    const l = strip(content[loc] as Record<string, unknown> | undefined);
    const hasText = l && Object.entries(l).some(([k, v]) => (spec?.list?.key === k ? (v as unknown[]).some((i) => !isEmpty(i)) : !isEmpty(v)));
    if (hasText) result[loc] = l;
  }
  return result;
}
