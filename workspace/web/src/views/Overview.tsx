import { motion } from 'framer-motion';
import { ACTIVITY, CLIENT, PEOPLE, PROJECTS, can } from '../lib/data';
import { day, daysTo, when } from '../lib/format';
import { projectById, useStore } from '../lib/store';
import { Avatar, AvatarStack, EASE, Icon } from '../components/ui';
import { CountUp, DrawBar, ProgressRing, RiseItem, Scramble, Stagger, TitleReveal } from '../components/motion/Motion';
import { SunMark } from '../components/Sun';
import { Phases } from './parts';
import { useSuns } from './SunView';

/*
 * The client's home, built to be read at a glance: numbers, rings, bars, the sun and icons first; words only
 * where a picture can't say it. Motion is the website's (titles slide up, numbers scramble, pieces rise).
 */

const activeProjects = () => PROJECTS.filter((p) => p.status !== 'complete');

/** A big number tile, website style. */
function Tile({ label, href, icon, children, hot = false }: { label: string; href: string; icon: string; children: React.ReactNode; hot?: boolean }) {
  return (
    <RiseItem>
      <a href={href} className={`group flex h-full flex-col justify-between gap-6 rounded-[8px] border p-5 transition-colors md:p-6 ${hot ? 'border-gold bg-[rgba(220,167,51,.06)]' : 'border-[var(--line)] bg-bg hover:border-[var(--line-strong)]'}`}>
        <span className="flex items-center justify-between">
          <span className="lab">{label}</span>
          <span className={`grid h-9 w-9 place-items-center rounded-full border transition-colors ${hot ? 'border-gold text-gold' : 'border-[var(--line-strong)] text-muted group-hover:border-gold group-hover:text-gold'}`}>
            <Icon name={icon} size={16} />
          </span>
        </span>
        {children}
      </a>
    </RiseItem>
  );
}

/** The current sun, large, with three numbers beside it. */
function SunHero() {
  const { suns } = useSuns();
  const sun = suns?.filter((s) => !s.complete).sort((a, b) => (a.missionNo ?? 0) - (b.missionNo ?? 0))[0] ?? suns?.[0];
  if (!sun) return null;
  return (
    <RiseItem>
      <a href="#/sun" className="group grid h-full items-center gap-6 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-gold sm:grid-cols-[auto_minmax(0,1fr)] md:p-6">
        <div className="sun-stage mx-auto" style={{ ['--sun-light' as string]: String(0.05 + 0.18 * (sun.raysLit / 12)) }}>
          <SunMark sun={sun} size={190} />
        </div>
        <div className="flex flex-col gap-5">
          <span className="lab">Mission {String(sun.missionNo ?? 0).padStart(3, '0')}</span>
          <span className="font-display text-[26px] font-bold leading-[1] tracking-[-0.035em] md:text-[30px]">{sun.name}</span>
          <div className="flex items-end gap-2">
            <CountUp value={sun.raysLit} pad={2} className="num text-[56px] text-gold" />
            <span className="mb-2 font-mono text-[13px] text-muted">/ 12 rays</span>
          </div>
          {sun.nextStep && (
            <span className="flex items-center gap-2 text-[13.5px] text-copy">
              <span className="h-[8px] w-[8px] rounded-full border border-gold" /> Next: {sun.nextStep.title}
            </span>
          )}
          <span className="lab inline-flex items-center gap-2 transition-colors group-hover:!text-gold">Sun View <Icon name="arrow" size={14} /></span>
        </div>
      </a>
    </RiseItem>
  );
}

const KIND_ICON: Record<string, string> = { Review: 'deliverables', Decision: 'requests', Task: 'check' };

function NeedsYou() {
  const { s } = useStore();
  const items = [
    ...s.deliverables
      .filter((d) => d.status === 'awaiting' && can('approve:deliverable'))
      .map((d) => ({ key: d.id, kind: 'Review', title: d.title, sub: projectById(d.projectId)?.name ?? '', href: `#/deliverables/${d.id}` })),
    ...s.requests
      .filter((r) => r.status === 'awaiting-you')
      .map((r) => ({ key: r.id, kind: 'Decision', title: r.title, sub: r.ref, href: `#/requests/${r.id}` })),
    ...PROJECTS.flatMap((p) =>
      p.tasks
        .filter((t) => t.owner === CLIENT.user.id && !t.done)
        .map((t) => ({ key: t.title + p.id, kind: 'Task', title: t.title, sub: p.name, href: `#/projects/${p.id}/plan` })),
    ),
  ];
  if (items.length === 0) {
    return (
      <RiseItem className="flex items-center gap-4 rounded-[8px] border border-[var(--line)] bg-bg p-5">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-gold text-[#141414]">
          <Icon name="check" size={18} />
        </span>
        <span className="font-display text-[20px] font-bold tracking-[-0.03em]">All clear<span className="text-gold">.</span></span>
      </RiseItem>
    );
  }
  return (
    <RiseItem>
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className="h3">Needs you</h2>
        <span className="grid h-6 min-w-6 place-items-center rounded-full bg-gold px-2 font-mono text-[12px] font-semibold text-[#141414]">{items.length}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((it) => (
          <a key={it.key} href={it.href} className="group flex items-center gap-4 rounded-[8px] border border-gold/40 bg-[rgba(220,167,51,.05)] p-4 transition-colors hover:border-gold">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold text-[#141414]">
              <Icon name={KIND_ICON[it.kind] ?? 'arrow'} size={18} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[15px] font-medium">{it.title}</span>
              <span className="truncate font-mono text-[11px] uppercase tracking-[0.1em] text-muted">{it.kind} · {it.sub}</span>
            </span>
          </a>
        ))}
      </div>
    </RiseItem>
  );
}

function ProjectCards() {
  const list = activeProjects();
  if (!list.length) return null;
  return (
    <RiseItem>
      <h2 className="h3 mb-3">Projects</h2>
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((p) => (
          <a key={p.id} href={`#/projects/${p.id}`} className="group flex flex-col gap-5 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)]" data-cursor="view">
            <div className="flex items-center gap-5">
              <ProgressRing value={p.progress} size={84} />
              <div className="flex min-w-0 flex-col gap-2">
                <span className="lab">{p.category}</span>
                <span className="truncate font-display text-[22px] font-bold leading-none tracking-[-0.035em] transition-colors group-hover:text-gold">{p.name}</span>
                <span className="flex items-center gap-2 text-[13px] text-muted">
                  <Icon name="calendar" size={14} /> {day(p.due)}
                </span>
              </div>
              <span className="ml-auto hidden sm:block">
                <AvatarStack ids={p.team.map((t) => t.id).slice(0, 4)} size={28} />
              </span>
            </div>
            {p.phases.length > 0 && <Phases phases={p.phases} />}
          </a>
        ))}
      </div>
    </RiseItem>
  );
}

/** Upcoming milestones on a horizontal line of dates. */
function ComingUp() {
  const next = PROJECTS.flatMap((p) => p.milestones.filter((m) => !m.done).map((m) => ({ ...m, project: p })))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);
  if (!next.length) return null;
  return (
    <RiseItem>
      <h2 className="h3 mb-3">Coming up</h2>
      <div className="relative rounded-[8px] border border-[var(--line)] bg-bg p-5">
        <motion.span className="absolute left-5 right-5 top-[46px] h-px origin-left bg-[var(--line-strong)]" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 1, ease: EASE, delay: 0.2 }} />
        <ol className="relative grid gap-4" style={{ gridTemplateColumns: `repeat(${next.length}, minmax(0, 1fr))` }}>
          {next.map((m) => {
            const soon = daysTo(m.date) <= 7;
            return (
              <li key={m.title + m.project.id} className="flex min-w-0 flex-col items-start gap-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">{day(m.date)}</span>
                <span className={`h-[14px] w-[14px] rounded-full border-2 ${soon ? 'border-gold bg-gold' : 'border-[var(--line-strong)] bg-ink'}`} />
                <span className="line-clamp-2 text-[13.5px] leading-[1.35]">{m.title}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </RiseItem>
  );
}

function Activity() {
  if (!ACTIVITY.length) return null;
  return (
    <RiseItem>
      <h2 className="h3 mb-3">Latest</h2>
      <ol className="rounded-[8px] border border-[var(--line)] bg-bg px-5 py-2">
        {ACTIVITY.slice(0, 5).map((a, i) => (
          <li key={i} className="flex items-center gap-3 border-b border-[var(--line)] py-3 last:border-0">
            <Avatar id={a.who} size={26} />
            <span className="min-w-0 flex-1 truncate text-[14px] text-copy">
              <span className="font-medium text-cream">{a.who === CLIENT.user.id ? 'You' : PEOPLE[a.who].name.split(' ')[0]}</span> · {a.text}
            </span>
            <span className="shrink-0 font-mono text-[11px] text-muted">{when(a.at)}</span>
          </li>
        ))}
      </ol>
    </RiseItem>
  );
}

export default function Overview() {
  const { s } = useStore();
  const active = activeProjects();
  const overall = active.length ? Math.round(active.reduce((n, p) => n + p.progress, 0) / active.length) : 0;
  const today = new Date();
  const awaiting = s.deliverables.filter((d) => d.status === 'awaiting').length;
  const open = s.requests.filter((r) => !['done', 'declined', 'cancelled'].includes(r.status));
  const byStage = [
    open.filter((r) => r.status === 'submitted').length,
    open.filter((r) => r.status === 'in-review' || r.status === 'awaiting-you').length,
    open.filter((r) => r.status === 'in-progress').length,
  ];

  return (
    <>
      <header className="mb-8 flex flex-col gap-3 md:mb-10">
        <Scramble text={today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} className="lab !text-gold" />
        <TitleReveal className="h1" lines={[<>Hi, {CLIENT.user.name.split(' ')[0]}<span className="text-gold">.</span></>]} />
      </header>

      <Stagger className="flex flex-col gap-8" step={0.08}>
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <SunHero />
          <div className="grid grid-cols-2 gap-3">
            <Tile label="Progress" href="#/projects" icon="projects">
              <ProgressRing value={overall} size={88} />
            </Tile>
            <Tile label="To review" href="#/deliverables" icon="deliverables" hot={awaiting > 0 && can('approve:deliverable')}>
              <CountUp value={awaiting} pad={2} className={`num text-[56px] ${awaiting ? 'text-gold' : ''}`} />
            </Tile>
            <Tile label="Requests" href="#/requests" icon="requests">
              <div className="flex flex-col gap-3">
                <CountUp value={open.length} pad={2} className="num text-[56px]" />
                <div className="flex gap-1" aria-label="Submitted, in review, in progress">
                  {byStage.map((n, i) => (
                    <span key={i} className="h-[6px] flex-1 rounded-full" style={{ background: n ? (i === 2 ? 'var(--gold)' : 'var(--cream)') : 'rgba(244,241,232,.1)', opacity: n ? 0.4 + i * 0.3 : 1 }} title={`${n}`} />
                  ))}
                </div>
              </div>
            </Tile>
            <Tile label="Projects" href="#/projects" icon="sun">
              <div className="flex flex-col gap-3">
                <CountUp value={active.length} pad={2} className="num text-[56px]" />
                <DrawBar value={PROJECTS.length ? ((PROJECTS.length - active.length) / PROJECTS.length) * 100 : 0} />
              </div>
            </Tile>
          </div>
        </div>

        <NeedsYou />
        <ProjectCards />
        <div className="grid gap-8 xl:grid-cols-2">
          <ComingUp />
          <Activity />
        </div>
      </Stagger>
    </>
  );
}
