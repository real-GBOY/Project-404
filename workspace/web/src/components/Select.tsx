import { AnimatePresence, motion } from 'framer-motion';
import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/*
 * The AURIC dropdown. Replaces the browser's native <select> everywhere in the workspace with one that looks and
 * moves like the website: a hairline field with a turning chevron, a panel that rises into place, the chosen
 * option marked in gold, and the cursor ring treating every option as a link.
 *
 * It is written as a drop-in for <select>: pass the same <option> children, `value`, and an `onChange` that reads
 * `e.target.value`. Keyboard: Enter / Space / Down opens; Up and Down move; Home and End jump; typing a letter
 * finds an option; Enter picks; Escape or Tab closes. ARIA: a combobox button controlling a listbox.
 */

type OptionData = { value: string; label: ReactNode; text: string; disabled: boolean };
type ChangeEvent = { target: { value: string } };

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children) : '';

function readOptions(children: ReactNode): OptionData[] {
  const out: OptionData[] = [];
  Children.toArray(children).forEach((child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>;
    if (el.type === 'option') {
      const label = el.props.children;
      out.push({ value: el.props.value != null ? String(el.props.value) : textOf(label), label, text: textOf(label), disabled: !!el.props.disabled });
    } else if (el.props.children) {
      out.push(...readOptions(el.props.children));
    }
  });
  return out;
}

export function Select({
  value,
  onChange,
  children,
  className = '',
  disabled = false,
  required = false,
  placeholder,
  id,
  ...rest
}: {
  value: string;
  onChange: (e: ChangeEvent) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const options = readOptions(children);
  const selected = options.find((o) => o.value === value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [up, setUp] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, bottom: 0, width: 0, max: 300 });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const autoId = useId().replace(/:/g, '');
  const listId = `sel-${autoId}`;

  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  const choose = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    setOpen(false);
    button.current?.focus();
    if (o.value !== value) onChange({ target: { value: o.value } });
  };
  const openList = () => {
    if (disabled || options.length === 0) return;
    const i = options.findIndex((o) => o.value === value);
    setActive(i >= 0 ? i : (enabled[0] ?? -1));
    setOpen(true);
  };

  // The panel is drawn in a layer above the page (a portal), so no scrolling sheet or card can clip it. Place it
  // under the field, or above when there is not enough room below.
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const r = root.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const flip = below < Math.min(300, options.length * 42 + 16) && r.top > below;
    setUp(flip);
    // Never taller than the room on the chosen side, so the last option is always reachable.
    const room = (flip ? r.top : below) - 18;
    setPos({ left: r.left, top: r.bottom + 6, bottom: window.innerHeight - r.top + 6, width: r.width, max: Math.max(120, Math.min(300, room)) });
  }, [open, options.length]);

  // Close on a click anywhere else, and when the page scrolls or resizes under it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open || active < 0) return;
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const move = (dir: 1 | -1) => {
    if (!enabled.length) return;
    const pos = enabled.indexOf(active);
    const next = pos < 0 ? (dir === 1 ? enabled[0] : enabled[enabled.length - 1]) : enabled[Math.min(enabled.length - 1, Math.max(0, pos + dir))];
    setActive(next!);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'Home':
        e.preventDefault();
        setActive(enabled[0] ?? -1);
        break;
      case 'End':
        e.preventDefault();
        setActive(enabled[enabled.length - 1] ?? -1);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
        break;
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const now = Date.now();
          typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
          const hit = enabled.find((i) => options[i]!.text.toLowerCase().startsWith(typed.current.text));
          if (hit !== undefined) setActive(hit);
        }
    }
  };

  const shown = selected ? selected.label : placeholder ?? options[0]?.label ?? '';
  const isPlaceholder = !selected || selected.value === '';

  return (
    <div ref={root} className={`relative ${className.includes('w-auto') ? 'inline-block' : 'block w-full'}`}>
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={rest['aria-label']}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        className={`field flex items-center justify-between gap-3 text-left ${open ? '!border-gold' : ''} ${disabled ? 'cursor-not-allowed opacity-50' : ''} ${className}`}
      >
        <span className={`truncate ${isPlaceholder ? 'text-muted' : ''}`}>{shown}</span>
        <motion.svg viewBox="0 0 20 20" width={14} height={14} className={`shrink-0 ${open ? 'text-gold' : 'text-muted'}`} animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} aria-hidden="true">
          <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        </motion.svg>
      </button>

      {/* Lets the browser's own form validation enforce `required`, as it would on a native select. */}
      {required && (
        <input tabIndex={-1} aria-hidden="true" required value={value} onChange={() => undefined} onFocus={() => button.current?.focus()} className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0" />
      )}

      {createPortal(
      <AnimatePresence>
        {open && (
          <motion.ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={rest['aria-label']}
            initial={{ opacity: 0, y: up ? 8 : -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: up ? 6 : -6, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            style={{ position: 'fixed', left: pos.left, minWidth: pos.width, maxHeight: pos.max, ...(up ? { bottom: pos.bottom } : { top: pos.top }) }}
            className={`thin-scroll z-[160] max-w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-[8px] border border-[var(--line-strong)] bg-surface p-1 ${up ? 'origin-bottom' : 'origin-top'}`}
          >
            {options.map((o, i) => {
              const isSel = o.value === value;
              const isActive = i === active;
              return (
                <li
                  key={o.value + i}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  onPointerEnter={() => !o.disabled && setActive(i)}
                  onClick={() => choose(i)}
                  className={`flex cursor-pointer items-center justify-between gap-4 whitespace-nowrap rounded-[6px] px-3 py-[9px] text-[14px] transition-colors ${o.disabled ? 'cursor-not-allowed opacity-40' : ''} ${isActive ? 'bg-[rgba(220,167,51,.12)] text-cream' : 'text-copy'} ${isSel ? '!text-gold' : ''}`}
                >
                  <span className="truncate">{o.label}</span>
                  {isSel && (
                    <svg viewBox="0 0 20 20" width={14} height={14} className="shrink-0" aria-hidden="true">
                      <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>,
      document.body,
      )}
    </div>
  );
}
