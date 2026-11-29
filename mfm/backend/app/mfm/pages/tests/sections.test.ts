import { describe, expect, it } from "vitest";
import { SECTION_TYPES, validateSection } from "@mfm/mfm/pages/domain/sections.js";
import { hasArabic, isValidSlug, slugify } from "@mfm/mfm/shared/slug.js";

describe("page sections", () => {
  it("covers exactly the 13 section types the database allows", () => {
    expect(SECTION_TYPES.sort()).toEqual(
      ["case_studies", "contact_info", "cta", "faq", "hero", "image_text", "logo_wall", "media_gallery", "rich_text", "services_grid", "statistics", "team_members", "testimonials"].sort(),
    );
  });

  it("accepts a valid bilingual hero", () => {
    const r = validateSection("hero", {
      config: { mediaId: "med_1", ctaHref: "/contact" },
      en: { title: "Integrated communications", ctaLabel: "Talk to us" },
      ar: { title: "اتصالات متكاملة", ctaLabel: "تواصل معنا" },
    }, ["en", "ar"]);
    expect(r.ok).toBe(true);
  });

  it("rejects script links, unknown keys and unknown types", () => {
    const js = validateSection("cta", { config: { href: "javascript:alert(1)" }, en: { title: "x", label: "y" } });
    expect(js.ok).toBe(false);
    const data = validateSection("cta", { config: { href: "data:text/html,hi" }, en: { title: "x", label: "y" } });
    expect(data.ok).toBe(false);
    const protoRelative = validateSection("cta", { config: { href: "//evil.example" }, en: { title: "x", label: "y" } });
    expect(protoRelative.ok).toBe(false);
    const extra = validateSection("hero", { config: {}, en: { title: "x", html: "<script>" } });
    expect(extra.ok).toBe(false);
    const stray = validateSection("hero", { config: {}, fr: { title: "x" } });
    expect(stray.ok).toBe(false);
    expect(validateSection("iframe", { config: {} })).toEqual({ ok: false, issues: [{ path: "type", message: 'Unknown section type "iframe"' }] });
  });

  it("allows half-written drafts but requires every published locale", () => {
    const draft = { config: {}, en: { title: "Only English so far" } };
    expect(validateSection("hero", draft).ok).toBe(true);
    const publish = validateSection("hero", draft, ["en", "ar"]);
    expect(publish).toMatchObject({ ok: false, issues: [{ path: "ar", message: "Missing Arabic content" }] });
  });

  it("only accepts the editor's structured document for rich text", () => {
    expect(validateSection("rich_text", { config: {}, en: { body: { type: "doc", content: [] } } }).ok).toBe(true);
    expect(validateSection("rich_text", { config: {}, en: { body: "<p>raw html</p>" } }).ok).toBe(false);
  });
});

describe("slugs and localization guards", () => {
  it("makes stable English and Arabic slugs", () => {
    expect(slugify("Gen Z Pulse Summit: Cap & Tie!")).toBe("gen-z-pulse-summit-cap-tie");
    expect(slugify("  Café   Société ")).toBe("cafe-societe");
    expect(slugify("قمّة جيل زد")).toBe("قمة-جيل-زد");
    expect(slugify("العلاقات العامة ٢٠٢٧")).toBe("العلاقات-العامة-٢٠٢٧");
  });

  it("validates slugs like the database CHECK", () => {
    expect(isValidSlug("gen-z-pulse")).toBe(true);
    expect(isValidSlug("قمة-جيل-زد")).toBe(true);
    for (const bad of ["", "Gen-Z", "gen--z", "-gen", "gen-", "gen z", "gen/z"]) expect(isValidSlug(bad)).toBe(false);
  });

  it("detects Arabic script so localized fields are not mixed up", () => {
    expect(hasArabic("Integrated communications")).toBe(false);
    expect(hasArabic("اتصالات متكاملة")).toBe(true);
  });
});
