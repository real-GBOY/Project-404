/**
 * Slugs for localized URLs. English slugs are ASCII kebab-case; Arabic slugs keep Arabic letters
 * (browsers and search engines handle them, percent-encoded on the wire). Mirrors the database
 * CHECK on every *_locales.slug column: lowercase letters/digits of any script, single hyphens.
 */

const MAX = 160;
// Arabic diacritics (tashkeel) and tatweel are dropped so the same word always yields the same slug.
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;

export function slugify(input: string): string {
  return input
    .normalize("NFKC")
    .replace(ARABIC_MARKS, "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // Latin accents: é → e
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX)
    .replace(/-+$/g, "");
}

export function isValidSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= MAX && slug === slug.toLowerCase() && /^[\p{L}\p{N}]+(-[\p{L}\p{N}]+)*$/u.test(slug);
}

/** True when a string contains Arabic script, used to stop English fields receiving Arabic text and the reverse. */
export function hasArabic(s: string): boolean {
  return /[؀-ۿݐ-ݿࢠ-ࣿ]/.test(s);
}
