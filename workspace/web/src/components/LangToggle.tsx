import { setLang, useLang } from '../lib/i18n';

/** Switch the interface between English and Arabic (right to left). Remembered in this browser. */
export default function LangToggle({ className = '' }: { className?: string }) {
  const lang = useLang();
  const next = lang === 'ar' ? 'en' : 'ar';
  return (
    <button
      type="button"
      data-no-translate
      onClick={() => setLang(next)}
      lang={next}
      aria-label={next === 'ar' ? 'التبديل إلى العربية' : 'Switch to English'}
      title={next === 'ar' ? 'العربية' : 'English'}
      className={`grid h-[38px] min-w-[38px] place-items-center rounded-full px-2 text-[13px] font-medium text-muted transition-colors hover:bg-surface hover:text-cream ${className}`}
    >
      {next === 'ar' ? <span style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>ع</span> : <span className="font-mono text-[11.5px]">EN</span>}
    </button>
  );
}
