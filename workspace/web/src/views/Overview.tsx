import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { ACTIVITY, CLIENT, PEOPLE, PROJECTS, can } from '../lib/data';
import { day, daysTo, relDays, when } from '../lib/format';
import { projectById, useStore } from '../lib/store';
import { Avatar, AvatarStack, EASE, Icon, Progress, Ring, Tag } from '../components/ui';
import { Phases } from './parts';
import { MissionLog, SunMark } from '../components/Sun';
import { useSuns } from './SunView';

const activeProjects = () => PROJECTS.filter((p) => p.status !== 'complete');

function Stat({ label, value, note, href, children }: { label: string; value: string | number; note: string; href?: string; children?: React.ReactNode }) {
  const body = (
    <>
      <span className="lab">{label}</span>
      <span className="flex items-end justify-between gap-3">
        <span className="num text-[44px] md:text-[52px]">{value}</span>
        {children}
      </span>
      <span className="text-[13px] text-muted">{note}</span>
    </>
  );
  const cls = 'flex flex-col gap-4 bg-ink p-5 md:p-6';
  return href ? (
    <a href={href} className={`${cls} group transition-colors hover:bg-bg`}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function NeedsYou() {
  const { s } = useStore();
  const items = [
    ...s.deliverables
      .filter((d) => d.status === 'awaiting' && can('approve:deliverable'))
      .map((d) => ({ key: d.id, kind: 'Review', title: `${d.title}, v${d.versions[0].v}`, sub: projectById(d.projectId)?.name ?? '', href: `#/deliverables/${d.id}`, due: d.versions[0].date })),
    ...s.requests
      .filter((r) => r.status === 'awaiting-you')
      .map((r) => ({ key: r.id, kind: 'Decision', title: r.title, sub: `${r.ref} · waiting on you`, href: `#/requests/${r.id}`, due: r.created })),
    ...PROJECTS.flatMap((p) =>
      p.tasks
        .filter((t) => t.owner === CLIENT.user.id && !t.done && !/approval/i.test(t.title))
        .map((t) => ({ key: t.title, kind: 'Task', title: t.title, sub: p.name, href: `#/projects/${p.id}/plan`, due: t.due })),
    ),
  ];
  return (
    <section className="panel">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4 md:px-6">
        <h2 className="h3">Needs you</h2>
        <span className="lab">{items.length} open</span>
      </div>
      {items.length === 0 ? (
        <p className="copy px-6 py-8 !text-[14px]">Nothing is waiting on you. The team will tell you here when something is.</p>
      ) : (
        <ul>
          {items.map((it, i) => (
            <li key={it.key} className={i ? 'border-t border-[var(--line)]' : ''}>
              <a href={it.href} className="group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-surface md:px-6">
                <span className="lab w-[68px] shrink-0 !text-[10px] !text-gold">{it.kind}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                  <span className="truncate text-[15px] font-medium">{it.title}</span>
                  <span className="truncate text-[13px] text-muted">{it.sub}</span>
                </span>
                {it.kind === 'Task' && <span className="hidden text-[13px] text-muted sm:inline">Due {day(it.due)}</span>}
                <Icon name="arrow" size={16} className="shrink-0 text-muted transition-colors group-hover:text-gold" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ActiveProjects() {
  const [id, setId] = useState(activeProjects()[0]?.id ?? '');
  const p = projectById(id);
  if (!p) return null;
  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-5 pt-4 md:px-6">
        <h2 className="h3 pb-4">Active projects</h2>
        <div role="tablist" aria-label="Active projects" className="no-scrollbar -mb-px flex gap-6 overflow-x-auto">
          {activeProjects().map((x) => (
            <button key={x.id} role="tab" aria-selected={x.id === id} onClick={() => setId(x.id)} className="tab relative">
              {x.name}
              {x.id === id && <motion.span layoutId="ov-tab" className="absolute inset-x-0 bottom-0 h-[2px] bg-gold" transition={{ duration: 0.35, ease: EASE }} />}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={p.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3, ease: EASE }} className="flex flex-col gap-7 p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex min-w-0 flex-col gap-2">
              <span className="lab">{p.category}</span>
              <span className="font-display text-[26px] font-normal leading-none tracking-[-0.005em] md:text-[32px]">{p.name}</span>
              <Tag kind="project" status={p.status} />
            </div>
            <div className="text-right">
              <span className="num text-[48px] text-gold md:text-[60px]">{p.progress}%</span>
            </div>
          </div>

          <Progress value={p.progress} />
          <Phases phases={p.phases} />

          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-[var(--line)] pt-6 sm:grid-cols-4">
            <div className="flex flex-col gap-2">
              <dt className="lab !text-[10px]">Now</dt>
              <dd className="text-[14px]">{p.milestone}</dd>
            </div>
            <div className="flex flex-col gap-2">
              <dt className="lab !text-[10px]">Started</dt>
              <dd className="text-[14px]">{day(p.start)}</dd>
            </div>
            <div className="flex flex-col gap-2">
              <dt className="lab !text-[10px]">Delivery</dt>
              <dd className="text-[14px]">
                {day(p.due)} <span className="text-muted">· {relDays(p.due)}</span>
              </dd>
            </div>
            <div className="flex flex-col gap-2">
              <dt className="lab !text-[10px]">Team</dt>
              <dd>
                <AvatarStack ids={p.team.map((t) => t.id)} />
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <a href={`#/projects/${p.id}`} className="btn btn-gold">
              Open project <Icon name="arrow" size={16} />
            </a>
            <a href={`#/projects/${p.id}/timeline`} className="btn btn-line">
              Timeline
            </a>
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

function ComingUp() {
  const next = PROJECTS.flatMap((p) => p.milestones.filter((m) => !m.done).map((m) => ({ ...m, project: p })))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);
  return (
    <section className="panel">
      <div className="border-b border-[var(--line)] px-5 py-4 md:px-6">
        <h2 className="h3">Coming up</h2>
      </div>
      <ol>
        {next.map((m, i) => (
          <li key={m.title + m.project.id} className={`flex items-center gap-4 px-5 py-[14px] md:px-6 ${i ? 'border-t border-[var(--line)]' : ''}`}>
            <span className="flex w-[46px] shrink-0 flex-col items-center leading-none">
              <span className="num text-[22px]">{m.date.slice(8, 10)}</span>
              <span className="lab mt-1 !text-[9.5px]">{day(m.date).split(' ')[1]}</span>
            </span>
            <span className="flex min-w-0 flex-col gap-[3px]">
              <span className="truncate text-[14.5px]">{m.title}</span>
              <span className="truncate text-[12.5px] text-muted">
                {m.project.name} · {relDays(m.date)}
              </span>
            </span>
            {daysTo(m.date) <= 7 && <span className="ml-auto h-[6px] w-[6px] shrink-0 bg-gold" title="This week" />}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Activity() {
  return (
    <section className="panel">
      <div className="border-b border-[var(--line)] px-5 py-4 md:px-6">
        <h2 className="h3">Recent activity</h2>
      </div>
      <ol className="px-5 py-2 md:px-6">
        {ACTIVITY.slice(0, 6).map((a, i) => (
          <li key={i} className="relative flex gap-3 py-3">
            <Avatar id={a.who} size={26} />
            <p className="min-w-0 flex-1 text-[14px] leading-[1.45] text-copy">
              <span className="font-medium text-cream">{a.who === CLIENT.user.id ? 'You' : PEOPLE[a.who].name.split(' ')[0]}</span> {a.text}
              <span className="mt-1 block text-[12px] text-muted">
                {projectById(a.projectId)?.name} · {when(a.at)}
              </span>
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function RecentRequests() {
  const { s } = useStore();
  return (
    <section className="panel">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4 md:px-6">
        <h2 className="h3">Your requests</h2>
        <a href="#/requests" className="lab transition-colors hover:!text-gold">
          All →
        </a>
      </div>
      <ul>
        {s.requests.slice(0, 4).map((r, i) => (
          <li key={r.id} className={i ? 'border-t border-[var(--line)]' : ''}>
            <a href={`#/requests/${r.id}`} className="flex flex-col gap-2 px-5 py-[14px] transition-colors hover:bg-surface md:px-6">
              <span className="flex items-center justify-between gap-3">
                <span className="font-mono text-[11px] text-muted">{r.id}</span>
                <Tag kind="request" status={r.status} />
              </span>
              <span className="text-[14.5px]">{r.title}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The client's current sun with its Mission Log; the full Sun View is one click away. */
function SunNow() {
  const { suns } = useSuns();
  const sun = suns?.filter((s) => !s.complete).sort((a, b) => (a.missionNo ?? 0) - (b.missionNo ?? 0))[0] ?? suns?.[0];
  if (!sun) return null;
  return (
    <a href="#/sun" className="group mb-6 grid items-center gap-6 border-y border-[var(--line)] py-6 transition-colors hover:border-[var(--line-strong)] md:grid-cols-[auto_minmax(0,1fr)]">
      <div className="sun-stage" style={{ ['--sun-light' as string]: String(0.04 + 0.16 * (sun.raysLit / 12)) }}>
        <SunMark sun={sun} size={168} />
      </div>
      <div>
        <MissionLog sun={sun} />
        <span className="lab mt-3 inline-block transition-colors group-hover:!text-gold">Open Sun View →</span>
      </div>
    </a>
  );
}

export default function Overview() {
  const { s } = useStore();
  const ACTIVE = activeProjects();
  const overall = ACTIVE.length ? Math.round(ACTIVE.reduce((n, p) => n + p.progress, 0) / ACTIVE.length) : 0;
  const today = new Date();
  const hour = today.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const awaiting = s.deliverables.filter((d) => d.status === 'awaiting').length;
  const open = s.requests.filter((r) => r.status !== 'done').length;

  return (
    <>
      <header className="mb-8 flex flex-col gap-3 md:mb-10">
        <span className="lab !text-gold">{today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <h1 className="h1">{greeting}, {CLIENT.user.name.split(' ')[0]}.</h1>
        <p className="copy max-w-[56ch]">
          {PROJECTS.length === 0 ? 'Your AURIC team has not set up a project for you yet. They will appear here as soon as they do. ' : ''}
          {awaiting > 0 ? `${awaiting === 1 ? 'One piece of work is' : `${awaiting} pieces of work are`} waiting for your review. ` : ''}
          {PROJECTS.length > 0 ? 'Everything else is moving: here is where each project stands today.' : ''}
        </p>
      </header>

      <SunNow />

      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--line)] xl:grid-cols-4">
        <Stat label="Active projects" value={ACTIVE.length} note={`${PROJECTS.length - ACTIVE.length} completed with AURIC`} href="#/projects" />
        <Stat label="Overall progress" value={`${overall}%`} note="Across active projects">
          <Ring value={overall} size={44} />
        </Stat>
        <Stat label="Awaiting review" value={awaiting} note="Deliverables for you" href="#/deliverables" />
        <Stat label="Open requests" value={open} note="Being handled by the team" href="#/requests" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <NeedsYou />
          <ActiveProjects />
          <Activity />
        </div>
        <div className="grid min-w-0 content-start gap-6 md:grid-cols-2 xl:grid-cols-1">
          <ComingUp />
          <RecentRequests />
        </div>
      </div>
    </>
  );
}
