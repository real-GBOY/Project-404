import { motion } from 'framer-motion';
import { TODAY, type Milestone, type Phase } from '../lib/data';
import { between, day, MONTH_NAMES, relDays, toDate } from '../lib/format';
import { EASE, Icon } from '../components/ui';

/** Phase stepper: one segment per phase, done / now / next. */
export function Phases({ phases }: { phases: Phase[] }) {
  return (
    <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${phases.length}, minmax(0, 1fr))` }}>
      {phases.map((ph, i) => (
        <li key={ph.name} className="flex min-w-0 flex-col gap-2">
          <span className={`h-[3px] ${ph.status === 'next' ? 'bg-[rgba(244,241,232,.12)]' : 'bg-gold'} ${ph.status === 'active' ? 'opacity-100' : ''}`}>
            {ph.status === 'active' && (
              <motion.span className="block h-full bg-cream" initial={{ scaleX: 0 }} animate={{ scaleX: [0, 1, 1], opacity: [1, 1, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: EASE, delay: i * 0.05 }} style={{ transformOrigin: 'left' }} />
            )}
          </span>
          <span className={`flex items-center gap-[6px] truncate text-[12.5px] ${ph.status === 'next' ? 'text-muted' : 'text-cream'}`}>
            {ph.status === 'done' && <Icon name="check" size={12} className="shrink-0 text-gold" />}
            {ph.status === 'active' && <span className="h-[6px] w-[6px] shrink-0 bg-gold" />}
            <span className="truncate">{ph.name}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Timeline. Wider screens: phases as bars on a month axis, milestones as markers and a
 * "today" line. Phones: the same milestones as a vertical list, which reads better than a
 * squeezed chart.
 */
export function Timeline({ phases, milestones, start, due }: { phases: Phase[]; milestones: Milestone[]; start: string; due: string }) {
  const from = phases[0]?.from ?? start;
  const to = phases[phases.length - 1]?.to ?? due;

  // Month ticks between from and to
  const ticks: { label: string; at: number }[] = [];
  const d = toDate(from);
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  while (d <= toDate(to)) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    ticks.push({ label: MONTH_NAMES[d.getMonth()], at: between(iso, from, to) });
    d.setMonth(d.getMonth() + 1);
  }
  const today = between(TODAY, from, to);
  const showToday = TODAY >= from && TODAY <= to;

  return (
    <>
      {/* Chart: tablet and up */}
      <div className="hidden md:block">
        <div className="relative ml-[120px] h-6 border-b border-[var(--line)]">
          {ticks.map((t) => (
            <span key={t.label + t.at} className="lab absolute top-0 !text-[10px]" style={{ left: `${t.at * 100}%` }}>
              {t.label}
            </span>
          ))}
        </div>
        <div className="relative">
          {/* grid + today line */}
          <div className="pointer-events-none absolute inset-y-0 left-[120px] right-0">
            {ticks.map((t) => (
              <span key={t.label + t.at} className="absolute inset-y-0 w-px bg-[var(--line)]" style={{ left: `${t.at * 100}%` }} />
            ))}
            {showToday && (
              <span className="absolute inset-y-0 z-10 w-px bg-cream" style={{ left: `${today * 100}%` }}>
                <span className="lab absolute -top-[1px] left-[6px] whitespace-nowrap rounded-[2px] bg-cream px-[6px] py-[2px] !text-[9.5px] !text-[#141414]">Today</span>
              </span>
            )}
          </div>

          {phases.map((ph, i) => {
            const a = between(ph.from, from, to);
            const b = between(ph.to, from, to);
            return (
              <div key={ph.name} className="flex h-[52px] items-center border-b border-[var(--line)]">
                <span className={`w-[120px] shrink-0 pr-3 text-[13.5px] ${ph.status === 'next' ? 'text-muted' : 'text-cream'}`}>{ph.name}</span>
                <span className="relative h-full flex-1">
                  <motion.span
                    className={`absolute top-1/2 h-[18px] -translate-y-1/2 rounded-[2px] ${ph.status === 'done' ? 'bg-gold' : ph.status === 'active' ? 'border border-gold bg-[rgba(220,167,51,.22)]' : 'border border-[var(--line-strong)]'}`}
                    style={{ left: `${a * 100}%`, width: `${Math.max(1.5, (b - a) * 100)}%`, transformOrigin: 'left' }}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.7, ease: EASE, delay: 0.08 * i }}
                  />
                </span>
              </div>
            );
          })}

          <div className="flex h-[64px] items-center">
            <span className="w-[120px] shrink-0 pr-3 text-[13.5px] text-muted">Milestones</span>
            <span className="relative h-full flex-1">
              {milestones.map((m) => (
                <span key={m.title} className="group absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${between(m.date, from, to) * 100}%` }}>
                  <span tabIndex={0} aria-label={`${m.title}, ${day(m.date)}`} className={`block h-[11px] w-[11px] rotate-45 ${m.done ? 'bg-gold' : 'border border-gold bg-ink'}`} />
                  <span className="pointer-events-none absolute bottom-[18px] left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-[3px] bg-cream px-[10px] py-[6px] text-[12px] font-medium text-[#141414] opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                    {m.title} · {day(m.date)}
                  </span>
                </span>
              ))}
            </span>
          </div>
        </div>
      </div>

      {/* List: phones */}
      <ol className="md:hidden">
        {milestones.map((m, i) => (
          <li key={m.title} className="relative flex gap-4 pb-6 last:pb-0">
            {i < milestones.length - 1 && <span className={`absolute left-[5px] top-[16px] h-full w-px ${m.done ? 'bg-gold' : 'bg-[var(--line-strong)]'}`} />}
            <span className={`relative mt-[5px] h-[11px] w-[11px] shrink-0 rotate-45 ${m.done ? 'bg-gold' : 'border border-gold bg-ink'}`} />
            <span className="flex flex-col gap-1">
              <span className={`text-[15px] ${m.done ? 'text-copy' : 'text-cream'}`}>{m.title}</span>
              <span className="text-[12.5px] text-muted">
                {day(m.date)} · {m.done ? 'done' : relDays(m.date)}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
