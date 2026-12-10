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

/**
 * Translate a whole text: the exact entry, else the entry for its core (without surrounding spaces and punctuation,
 * which are kept), else the first matching pattern. Anything unknown is returned as is.
 */
export function translateText(text: string): string {
  const exact = AR[text];
  if (exact) return exact;
  const m = /^([\s.,:;·—–()-]*)(.*?)([\s.,:;!?·…—–()-]*)$/s.exec(text);
  if (!m || !m[2]) return text;
  const [, lead, core, trail] = m as unknown as [string, string, string, string];
  if (AR[core]) return lead + AR[core] + trail;
  // The entry includes the punctuation ("Sending…", "Saved."): keep only the spacing around it.
  const withTrail = AR[core + trail.trim()];
  if (withTrail) return lead + withTrail + trail.replace(trail.trim(), '');
  if (AR[core + '.']) return lead + AR[core + '.']!.replace(/\.$/, '') + trail;
  for (const [re, fn] of AR_PATTERNS) {
    const r = re.exec(core);
    if (r) return lead + fn(r) + trail;
  }
  return text;
}
