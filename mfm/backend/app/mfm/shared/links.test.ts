import { describe, expect, it } from "vitest";
import { validateSection } from "@mfm/mfm/pages/domain/sections.js";
import { richDocIssues } from "@mfm/mfm/shared/rich-text.js";

/** Links editors write must stay on this site or point to a real http(s)/mailto/tel target. */
const link = (href: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href } }] }] }] });
const cta = (ctaHref: string) => validateSection("cta", { config: { href: ctaHref }, en: { title: "Talk", label: "Go" } });

describe("link safety", () => {
  it("allows site paths, anchors and http(s)/mailto/tel in rich text", () => {
    for (const href of ["/about", "/about#team", "#top", "https://mfm.example/x", "http://x.example", "mailto:hi@mfm.example", "tel:+201000000000"]) {
      expect(richDocIssues(link(href)), href).toEqual([]);
    }
  });

  it("refuses script URLs and protocol-relative tricks in rich text", () => {
    for (const href of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "//evil.example", "/\\evil.example", "vbscript:x"]) {
      expect(richDocIssues(link(href)).length, href).toBeGreaterThan(0);
    }
  });

  it("applies the same rule to section links", () => {
    expect(cta("/contact").ok).toBe(true);
    expect(cta("https://mfm.example").ok).toBe(true);
    for (const href of ["//evil.example", "/\\evil.example", "javascript:alert(1)", "http://insecure.example"]) {
      expect(cta(href).ok, href).toBe(false);
    }
  });

  it("rejects a __proto__ attribute key (TipTap mergeAttributes advisory) and any unknown attribute", () => {
    const doc = JSON.parse('{"type":"doc","content":[{"type":"paragraph","attrs":{"__proto__":{"onclick":"alert(1)"}},"content":[{"type":"text","text":"x"}]}]}');
    expect(richDocIssues(doc).length).toBeGreaterThan(0);
    const img = JSON.parse('{"type":"doc","content":[{"type":"image","attrs":{"mediaId":"med_1","onerror":"alert(1)"}}]}');
    expect(richDocIssues(img).length).toBeGreaterThan(0);
  });
});
