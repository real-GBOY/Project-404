import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, type ReactNode } from 'react';
import { Scramble, TitleReveal } from './motion/Motion';

export const EASE = [0.22, 1, 0.36, 1] as const;

/* ── Brand ─────────────────────────────────────────────────────────────── */

const RAYS = Array.from({ length: 12 }, (_, i) => i * 30);

/** The AURIC radiant-sun mark, identical to the website's. */
export function AuricMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} fill="currentColor" aria-hidden="true">
      {RAYS.map((deg, i) => {
        const short = i % 2 === 1;
        const w = short ? 4.5 : 5.8;
        return <rect key={deg} x={32 - w / 2} y={short ? 5.1 : 1.3} width={w} height={short ? 9 : 14} rx={1.2} transform={`rotate(${deg} 32 32)`} />;
      })}
      <circle cx="32" cy="32" r="10.2" />
    </svg>
  );
}

export function Logo({ word = true }: { word?: boolean }) {
  return (
    <span dir="ltr" className="inline-flex shrink-0 items-center gap-[9px]">
      <AuricMark size={22} className="shrink-0 text-gold" />
      {word && (
        <span className="font-pixel text-[11px] text-cream">
          A<span className="text-gold">U</span>RIC
        </span>
      )}
    </span>
  );
}

/* ── Icons (1.5px strokes, 20px box) ───────────────────────────────────── */

const PATHS: Record<string, ReactNode> = {
  overview: <path d="M3 3h6v8H3zM11 3h6v5h-6zM11 10h6v7h-6zM3 13h6v4H3z" />,
  sun: <path d="M10 7.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6zM10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2.1 2.1M13.9 13.9L16 16M16 4l-2.1 2.1M6.1 13.9L4 16" />,
  projects: <path d="M2.5 5.5h15v11h-15zM2.5 5.5l2-2.5h4l1.5 2.5" />,
  requests: <path d="M4 3h12v14l-3-2-3 2-3-2-3 2zM7 7h6M7 10h4" />,
  deliverables: <path d="M3 7l7-4 7 4v7l-7 4-7-4zM3 7l7 4 7-4M10 11v7" />,
  messages: <path d="M3 4h14v10H8l-4 3v-3H3z" />,
  bell: <path d="M5 13V9a5 5 0 0110 0v4l1.5 2h-13zM8 17.5h4" />,
  plus: <path d="M10 4v12M4 10h12" />,
  arrow: <path d="M4 10h12M11 5l5 5-5 5" />,
  back: <path d="M16 10H4M9 5l-5 5 5 5" />,
  close: <path d="M5 5l10 10M15 5L5 15" />,
  check: <path d="M4 10.5l4 4 8-9" />,
  clip: <path d="M14.5 9.5l-5.3 5.3a3 3 0 01-4.3-4.2l6-6a2 2 0 012.9 2.8l-6 6a1 1 0 01-1.4-1.4l5.3-5.3" />,
  download: <path d="M10 3v10M5.5 8.5L10 13l4.5-4.5M3.5 17h13" />,
  send: <path d="M3 10l14-6-5 13-2.5-5.5z" />,
  play: <path d="M7 5l8 5-8 5z" />,
  search: <path d="M9 15a6 6 0 100-12 6 6 0 000 12zM13.5 13.5L17 17" />,
  support: <path d="M10 17.5a7.5 7.5 0 100-15 7.5 7.5 0 000 15zM8 8a2 2 0 113 1.7c-.6.4-1 .8-1 1.5M10 14h.01" />,
  calendar: <path d="M3 5h14v12H3zM3 8.5h14M7 3v4M13 3v4" />,
  more: <path d="M5 10h.01M10 10h.01M15 10h.01" />,
  edit: <path d="M13.5 3.5l3 3L7 16H4v-3zM11.5 5.5l3 3" />,
  clock: <><circle cx="10" cy="10" r="7" /><path d="M10 6.2V10l2.6 1.6" /></>,
  invoice: <><path d="M5 2.8h7.5L15.5 6v11.2l-2-1.2-1.8 1.2-1.7-1.2-1.7 1.2-1.8-1.2-1.5 1.2z" /><path d="M7.5 8h5M7.5 11h5M7.5 14h3" /></>,
  link: <path d="M8.5 11.5a3 3 0 004.2 0l3-3a3 3 0 00-4.2-4.2l-1 1M11.5 8.5a3 3 0 00-4.2 0l-3 3a3 3 0 004.2 4.2l1-1" />,
  company: <path d="M3 17V5l6-2v14M9 7h8v10M5.5 7.5h1M5.5 10.5h1M5.5 13.5h1M12 10h2M12 13h2M2 17h16" />,
  team: <path d="M7 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM2.5 16a4.5 4.5 0 019 0M13.5 9a2 2 0 100-4M14.5 12a3.5 3.5 0 013 4" />,
  tasks: <path d="M8 5h9M8 10h9M8 15h9M3 5l1 1 2-2M3 10l1 1 2-2M3 15l1 1 2-2" />,
  files: <path d="M5 2.5h6.5L15.5 6.5V17.5H5zM11.5 2.5V6.5h4M7.5 10h5M7.5 13h5" />,
  settings: <path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M15.7 4.3l-1.4 1.4M5.7 14.3l-1.4 1.4" />,
  mail: <path d="M2.5 5h15v10h-15zM2.5 5l7.5 6 7.5-6" />,
  user: <path d="M10 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3.5 17.5a6.5 6.5 0 0113 0" />,
};

export function Icon({ name, size = 18, className = '' }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

/* ── People ────────────────────────────────────────────────────────────── */

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/** A person's initials in a gold (AURIC) or cream (client) disc. */
export function Avatar({ name, size = 28, ring = false, client = false, title }: { name: string; size?: number; ring?: boolean; client?: boolean; title?: string }) {
  return (
    <span
      title={title ?? name}
      className={`grid shrink-0 place-items-center rounded-full font-display font-bold ${client ? 'bg-cream text-[#141414]' : 'bg-gold text-[#141414]'} ${ring ? 'border-2 border-bg' : ''}`}
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.34) }}
    >
      {initialsOf(name)}
    </span>
  );
}

export function AvatarStack({ names, size = 26, max = 5 }: { names: string[]; size?: number; max?: number }) {
  const shown = names.slice(0, max);
  return (
    <span className="flex -space-x-[7px]" aria-label={names.join(', ')}>
      {shown.map((n, i) => (
        <Avatar key={n + i} name={n} size={size} ring />
      ))}
      {names.length > max && (
        <span className="grid place-items-center rounded-full border-2 border-bg bg-surface font-mono text-muted" style={{ width: size, height: size, fontSize: Math.max(9, size * 0.34) }}>
          +{names.length - max}
        </span>
      )}
    </span>
  );
}

/* ── Progress ──────────────────────────────────────────────────────────── */

export function Progress({ value, className = '' }: { value: number; className?: string }) {
  return (
    <div className={`h-[3px] w-full bg-[rgba(244,241,232,.1)] ${className}`} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className="h-full origin-left bg-gold" style={{ width: `${value}%` }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.9, ease: EASE }} />
    </div>
  );
}

/** Ring used for the overall-progress figure. */
export function Ring({ value, size = 64 }: { value: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(244,241,232,.1)" strokeWidth={3} />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--gold)"
        strokeWidth={3}
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c * (1 - value / 100) }}
        transition={{ duration: 1.1, ease: EASE }}
      />
    </svg>
  );
}

/* ── Status tags: gold = moving, cream = needs you, green = done, muted = queued ── */

/* ── Layout helpers ────────────────────────────────────────────────────── */

/** Page title the website way: a decoding label, then a short headline sliding up, ending on a gold dot. */
export function PageHead({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5 md:mb-10">
      <div className="flex min-w-0 flex-col gap-3">
        <Scramble text={eyebrow} className="lab !text-gold" />
        <TitleReveal className="h1" lines={[typeof title === 'string' ? <>{title}<span className="text-gold">.</span></> : title]} />
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

/** Enter animation shared by every view. */
export function View({ children, k }: { children: ReactNode; k: string }) {
  return (
    <motion.div key={k} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }}>
      {children}
    </motion.div>
  );
}

/**
 * Side panel on desktop and tablet, full-height sheet on phones.
 * Closes with Escape or the backdrop.
 */
export function Sheet({ open, onClose, label, children, wide = false }: { open: boolean; onClose: () => void; label: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', on);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          <button aria-label="Close" className="absolute inset-0 h-full w-full cursor-default bg-[rgba(10,10,11,.72)]" onClick={onClose} />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className={`thin-scroll absolute inset-x-0 bottom-0 top-10 flex flex-col overflow-y-auto rounded-t-[10px] border-t border-[var(--line-strong)] bg-bg md:inset-y-0 md:left-auto md:right-0 md:top-0 md:w-full md:rounded-none md:border-l md:border-t-0 ${wide ? 'md:max-w-[720px]' : 'md:max-w-[520px]'}`}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.4, ease: EASE }}
          >
            {children}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SheetHead({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return (
    <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--line)] bg-bg px-5 py-5 md:px-7">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="lab !text-gold">{eyebrow}</span>
        <h2 className="h2">{title}</h2>
      </div>
      <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] border border-[var(--line-strong)] text-copy transition-colors hover:border-gold hover:text-gold">
        <Icon name="close" />
      </button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="copy border-t border-[var(--line)] py-8 text-center !text-[14px]">{children}</p>;
}
