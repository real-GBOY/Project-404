import { getLang } from './i18n';
import { AR, AR_PATTERNS } from './ar';

/*
 * Translation. The English text is the key: t('Save') is 'Save' in English and 'حفظ' in Arabic. A missing entry
 * falls back to English, so nothing ever shows a raw key. Dynamic texts ("3 pending", "Hello, Priya.") are matched by
 * the patterns in ./ar.ts.
 */
export function t(en: string): string {
  if (getLang() !== 'ar') return en;
  return translateText(en);
}

/** Translate a whole text (exact entry, else trimmed entry, else the first matching pattern), or return it as is. */
export function translateText(text: string): string {
  const exact = AR[text];
  if (exact) return exact;
  const trimmed = text.trim();
  if (!trimmed) return text;
  const hit = AR[trimmed] ?? AR[trimmed.replace(/\.$/, '')] ;
  if (hit) return text.replace(trimmed, trimmed.endsWith('.') && !AR[trimmed] ? `${hit}.` : hit);
  for (const [re, fn] of AR_PATTERNS) {
    const m = re.exec(trimmed);
    if (m) return text.replace(trimmed, fn(m));
  }
  return text;
}
