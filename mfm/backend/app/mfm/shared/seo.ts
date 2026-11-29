import { Forbidden } from "@core/kernel/errors.js";
import type { Can } from "./access.js";

const SEO_KEYS = ["seoTitle", "seoDescription", "ogTitle", "ogDescription", "ogMediaId", "canonicalUrl", "robots"];

/** SEO and social metadata need `manage:mfm_seo`; content permissions alone are not enough. */
export function assertSeoAllowed(locales: Partial<Record<"en" | "ar", object | undefined>> | undefined, can: Can): void {
  if (!locales || can("manage:mfm_seo")) return;
  for (const l of Object.values(locales)) {
    if (l && SEO_KEYS.some((k) => (l as Record<string, unknown>)[k] !== undefined)) {
      throw Forbidden("mfm.seo.forbidden", "Editing SEO settings requires manage:mfm_seo");
    }
  }
}
