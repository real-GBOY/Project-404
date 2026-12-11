import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtDate, fromISODate, monthNames, toISODate, todayISO, useLang, weekStart, weekdayNames } from '../lib/i18n';
import { t } from '../lib/translate';

/*
 * The AURIC date picker, in place of the browser's native one: a hairline field like the dropdown, and a calendar
 * that rises into place with the chosen day in gold. A drop-in for <input type="date">: `value` is "YYYY-MM-DD" (or
 * ""), `onChange` receives { target: { value } }. `min` / `max` disable days outside the range and are enforced by
 * the form (a custom validity message), as the native input does.
 *
 * Keyboard: Enter / Space / Down opens; arrows move a day or a week; Page Up / Page Down a month; Home / End the
 * week's first / last day; Enter picks; Escape closes. ARIA: a button opening a dialog with a grid of days.
 */
type ChangeEvent = { target: { value: string } };

export function DatePicker({
  value,
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  placeholder,
  id,
  className = '',
  ...rest
}: {
  value: string;
  onChange: (e: ChangeEvent) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  className?: string;
  'aria-label'?: string;
}) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => monthOf(value || todayISO()));
  const [active, setActive] = useState(value || todayISO());
  const [up, setUp] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, bottom: 0 });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const dialogId = `dp-${useId().replace(/:/g, '')}`;

  const outOfRange = (iso: string) => (!!min && iso < min) || (!!max && iso > max);

  // The form enforces min / max / required like a native date input.
  useEffect(() => {
    const el = hidden.current;
    if (!el) return;
    el.setCustomValidity(
      value && min && value < min ? `${t('Choose')} ${fmtDate(min, undefined, lang)} ${t('or later.')}`
      : value && max && value > max ? `${t('Choose')} ${fmtDate(max, undefined, lang)} ${t('or earlier.')}`
      : '',
    );
  }, [value, min, max, lang]);

  const openPanel = () => {
    if (disabled) return;
    const start = value || (min && todayISO() < min ? min : todayISO());
    setActive(start);
    setView(monthOf(start));
    setOpen(true);
  };
  const choose = (iso: string) => {
    if (outOfRange(iso)) return;
    setOpen(false);
    button.current?.focus();
    if (iso !== value) onChange({ target: { value: iso } });
  };

  // Place the calendar next to its field: below it, or above when there is more room there (measured on the real
  // panel), kept inside the window. It follows the field while the page or a sheet scrolls, and closes only once the
  // field itself has scrolled out of view.
  const place = () => {
    if (!root.current) return;
    const r = root.current.getBoundingClientRect();
    const h = panel.current?.offsetHeight || 380;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const flip = below < h + 6 && above > below;
    const width = 300;
    const left = Math.max(12, Math.min(lang === 'ar' ? r.right - width : r.left, window.innerWidth - width - 12));
    setUp(flip);
    setPos({ left, top: r.bottom + 6, bottom: window.innerHeight - r.top + 6 });
    return r;
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    // Once the panel has rendered, place it again with its real height.
    const id = requestAnimationFrame(() => place());
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lang, view]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const tgt = e.target as Node;
      if (!root.current?.contains(tgt) && !panel.current?.contains(tgt)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (panel.current?.contains(e.target as Node)) return;
      const r = place();
      if (r && (r.bottom < 0 || r.top > window.innerHeight)) setOpen(false);
    };
    const onResize = () => place();
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lang]);

  // Keep keyboard focus on the active day while the calendar is open.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>(`[data-day="${active}"]`)?.focus({ preventScroll: true });
  }, [open, active, view]);

  const shift = (days: number) => {
    const d = fromISODate(active);
    d.setDate(d.getDate() + days);
    const iso = toISODate(d);
    setActive(iso);
    setView(monthOf(iso));
  };
  const shiftMonth = (months: number) => {
    const d = fromISODate(active);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    d.setDate(Math.min(day, daysIn(d.getFullYear(), d.getMonth())));
    const iso = toISODate(d);
    setActive(iso);
    setView(monthOf(iso));
  };
  const first = weekStart(lang);
  const rtl = lang === 'ar';

  const onGridKey = (e: React.KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowLeft: () => shift(rtl ? 1 : -1),
      ArrowRight: () => shift(rtl ? -1 : 1),
      ArrowUp: () => shift(-7),
      ArrowDown: () => shift(7),
      PageUp: () => shiftMonth(-1),
      PageDown: () => shiftMonth(1),
      Home: () => shift(-((fromISODate(active).getDay() - first + 7) % 7)),
      End: () => shift(6 - ((fromISODate(active).getDay() - first + 7) % 7)),
      Enter: () => choose(active),
      ' ': () => choose(active),
      Escape: () => {
        setOpen(false);
        button.current?.focus();
      },
    };
    const fn = keys[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    } else if (e.key === 'Tab') {
      // keep Tab inside the calendar's buttons; leaving closes it
    }
  };

  // Six rows of seven days covering the viewed month.
  const [vy, vm] = view;
  const firstOfMonth = new Date(vy, vm, 1);
  const lead = (firstOfMonth.getDay() - first + 7) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => toISODate(new Date(vy, vm, 1 - lead + i)));
  const today = todayISO();
  const months = monthNames(lang);

  return (
    <div ref={root} className={`relative block w-full ${className}`}>
      <button
        ref={button}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        aria-label={rest['aria-label'] ? `${rest['aria-label']}${value ? `: ${fmtDate(value, { day: 'numeric', month: 'long', year: 'numeric' }, lang)}` : ''}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openPanel())}
        onKeyDown={(e) => {
          if (!open && ['ArrowDown', 'Enter', ' '].includes(e.key)) {
            e.preventDefault();
            openPanel();
          }
        }}
        className={`field flex items-center justify-between gap-3 text-start ${open ? '!border-gold' : ''} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        <span className={`truncate ${value ? '' : 'text-muted'}`}>{value ? fmtDate(value, undefined, lang) : (placeholder ?? t('Pick a date'))}</span>
        <svg viewBox="0 0 20 20" width={15} height={15} className={`shrink-0 ${open ? 'text-gold' : 'text-muted'}`} aria-hidden="true">
          <rect x="3" y="4.5" width="14" height="12.5" rx="2" fill="none" stroke="currentColor" strokeWidth={1.5} />
          <path d="M3 8.5h14M7 3v3M13 3v3" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
      </button>

      {/* Lets the form enforce required / min / max like a native date input. */}
      <input
        ref={hidden}
        tabIndex={-1}
        aria-hidden="true"
        required={required}
        value={value}
        onChange={() => undefined}
        onFocus={() => button.current?.focus()}
        className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
      />

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panel}
              id={dialogId}
              role="dialog"
              aria-label={rest['aria-label'] ?? t('Choose a date')}
              dir={rtl ? 'rtl' : 'ltr'}
              initial={{ opacity: 0, y: up ? 8 : -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: up ? 6 : -6, scale: 0.98, transition: { duration: 0.12 } }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              style={{ position: 'fixed', left: pos.left, width: 300, ...(up ? { bottom: pos.bottom } : { top: pos.top }) }}
              className={`z-[170] rounded-[10px] border border-[var(--line-strong)] bg-surface p-3 shadow-[0_18px_50px_rgba(0,0,0,.45)] ${up ? 'origin-bottom' : 'origin-top'}`}
            >
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:text-gold" aria-label={t('Previous month')} onClick={() => shiftMonth(-1)}>
                  <Chevron dir={rtl ? 'right' : 'left'} />
                </button>
                <span className="font-display text-[15px] font-semibold tracking-tight" aria-live="polite">
                  {months[vm]} <span className="text-gold">{vy}</span>
                </span>
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:text-gold" aria-label={t('Next month')} onClick={() => shiftMonth(1)}>
                  <Chevron dir={rtl ? 'left' : 'right'} />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-0.5 px-0.5 pb-1" aria-hidden="true">
                {weekdayNames(first, lang).map((w, i) => (
                  <span key={i} className="lab grid h-7 place-items-center !text-[10px]">{w}</span>
                ))}
              </div>
              <div role="grid" aria-label={`${months[vm]} ${vy}`} className="grid grid-cols-7 gap-0.5" onKeyDown={onGridKey}>
                {cells.map((iso) => {
                  const inMonth = fromISODate(iso).getMonth() === vm;
                  const sel = iso === value;
                  const isToday = iso === today;
                  const off = outOfRange(iso);
                  return (
                    <button
                      key={iso}
                      type="button"
                      role="gridcell"
                      data-day={iso}
                      tabIndex={iso === active ? 0 : -1}
                      aria-selected={sel}
                      aria-current={isToday ? 'date' : undefined}
                      aria-disabled={off || undefined}
                      aria-label={fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, lang)}
                      onClick={() => choose(iso)}
                      onMouseEnter={() => !off && setActive(iso)}
                      className={[
                        'relative grid h-9 place-items-center rounded-[7px] text-[13.5px] tabular-nums outline-none transition-colors',
                        off ? 'cursor-not-allowed text-muted opacity-30' : 'cursor-pointer',
                        sel ? 'bg-gold font-semibold text-[#141414]' : iso === active ? 'bg-[rgba(220,167,51,.14)] text-cream' : inMonth ? 'text-copy hover:bg-[rgba(220,167,51,.1)]' : 'text-muted opacity-50',
                        'focus-visible:ring-1 focus-visible:ring-gold',
                      ].join(' ')}
                    >
                      {fromISODate(iso).getDate()}
                      {isToday && !sel && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-gold" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[var(--line)] px-1 pt-2">
                <button type="button" className="text-[12.5px] text-gold hover:underline disabled:opacity-40" disabled={outOfRange(today)} onClick={() => choose(today)}>{t('Today')}</button>
                {!required && value && (
                  <button type="button" className="text-[12.5px] text-muted hover:text-cream" onClick={() => { setOpen(false); button.current?.focus(); onChange({ target: { value: '' } }); }}>{t('Clear')}</button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 20 20" width={14} height={14} aria-hidden="true">
      <path d={dir === 'left' ? 'M12.5 5l-5 5 5 5' : 'M7.5 5l5 5-5 5'} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const monthOf = (iso: string): [number, number] => {
  const d = fromISODate(iso);
  return [d.getFullYear(), d.getMonth()];
};
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
