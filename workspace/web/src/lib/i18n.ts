import { useSyncExternalStore } from 'react';

/*
 * Language of the interface: English or Arabic (right to left). The choice is kept in this browser and applied to
 * <html lang dir>. Screens read it through `useLang()`; dates and numbers are formatted for it with `fmtDate` etc.
 * The words themselves are translated by `t()` and, for the existing screens, by the page translator in
 * ./translate.ts, both from the dictionary in ./ar.ts.
 */
export type Lang = 'en' | 'ar';
const KEY = 'auric-workspace-lang';
const listeners = new Set<() => void>();

function read(): Lang {
  try {
    return localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

let current: Lang = read();

export function getLang(): Lang {
  return current;
}

export function applyLang(lang: Lang = current) {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

export function setLang(lang: Lang) {
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
  applyLang(lang);
  listeners.forEach((l) => l());
}

export function onLangChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function useLang(): Lang {
  return useSyncExternalStore(onLangChange, getLang, getLang);
}

if (typeof window !== 'undefined') {
  applyLang();
  // Another tab switched language: follow it.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      current = read();
      applyLang();
      listeners.forEach((l) => l());
    }
  });
}

const intlLocale = (lang: Lang) => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

/** "10 Dec 2026" / "١٠ ديسمبر ٢٠٢٦" style (Western digits in Arabic, as the brand guide asks). */
export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }, lang: Lang = current) {
  if (!iso) return '—';
  const d = iso.length === 10 ? fromISODate(iso) : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(intlLocale(lang), opts).format(d);
}

export function fmtMoney(amount: number, currency: string, lang: Lang = current) {
  return new Intl.NumberFormat(intlLocale(lang), { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
}

export function monthNames(lang: Lang = current, style: 'long' | 'short' = 'long') {
  const f = new Intl.DateTimeFormat(intlLocale(lang), { month: style });
  return Array.from({ length: 12 }, (_, m) => f.format(new Date(2026, m, 1)));
}

/** Short weekday names starting from `first` (0 = Sunday … 6 = Saturday). */
export function weekdayNames(first: number, lang: Lang = current) {
  const f = new Intl.DateTimeFormat(intlLocale(lang), { weekday: lang === 'ar' ? 'short' : 'narrow' });
  // 2026-11-01 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 10, 1 + ((first + i) % 7))));
}

/** First day of the week: Saturday in Arabic (Egypt and the Gulf), Monday in English. */
export const weekStart = (lang: Lang = current) => (lang === 'ar' ? 6 : 1);

/** Local calendar dates as YYYY-MM-DD, never through UTC (no off-by-one-day across time zones). */
export function toISODate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function fromISODate(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}
export const todayISO = () => toISODate(new Date());
