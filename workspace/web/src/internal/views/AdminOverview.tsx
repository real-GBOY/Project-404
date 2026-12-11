import { useMemo, useState } from 'react';
import { AuricMark, Icon } from '../../components/ui';
import { CountUp, ProgressRing, RiseItem, Scramble, Stagger, TitleReveal } from '../../components/motion/Motion';
import { ErrorNote, Loading, shortDate, useLoad } from '../kit';
import type { ProjectSummary } from '../../lib/types';
import { fmtDate } from '../../lib/i18n';

type Overview = {
  companies: number;
  teamMembers: number;
  projects: { planning: number; inProgress: number; onHold: number; completed: number; archived?: number };
  tasks?: { open: number; inReview: number; completed: number };
  openRequests?: number;
  pendingInvitations?: number;
  averageProgress: number;
  upcomingMilestones: { id: string; title: string; dueOn: string; projectId: string; projectName: string }[];
  latestUpdates: { id: string; title: string; createdAt: string; projectId: string; projectName: string; authorName: string; visibleToClient: boolean }[];
};

/** The admin's home: the whole business at a glance, then what's coming and what just happened. */
export default function AdminOverview() {
  const o = useLoad<Overview>('/workspace/overview');
  const projects = useLoad<ProjectSummary[]>('/workspace/projects');
  if (o.loading && !o.data) return <Loading what="Loading the overview" />;
  if (o.error || !o.data) return <ErrorNote message={o.error ?? 'Could not load the overview.'} retry={o.reload} />;
  const d = o.data;
  const today = new Date().toISOString().slice(0, 10);
  const total = d.projects.planning + d.projects.inProgress + d.projects.onHold + d.projects.completed;
  const bars: [string, number, string][] = [
    ['Planning', d.projects.planning, 'rgb(var(--c-cream) / .35)'],
    ['In progress', d.projects.inProgress, 'var(--gold)'],
    ['On hold', d.projects.onHold, 'var(--cream)'],
    ['Completed', d.projects.completed, 'rgb(var(--c-ok))'],
  ];

  return (
    <>
      <header className="mb-8 flex flex-col gap-3 md:mb-10">
        <Scramble text={fmtDate((new Date()).toISOString(), { weekday: 'long', day: 'numeric', month: 'long' })} className="lab !text-gold" />
        <TitleReveal className="h1" lines={[<>Overview<span className="text-gold">.</span></>]} />
      </header>

      <Stagger className="flex flex-col gap-8" step={0.07}>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile label="Companies" icon="company" href="#/companies"><CountUp value={d.companies} pad={2} className="num text-[56px]" /></Tile>
          <Tile label="Active projects" icon="projects" href="#/projects"><CountUp value={d.projects.planning + d.projects.inProgress} pad={2} className="num text-[56px] text-gold" /></Tile>
          <Tile label="Team" icon="team" href="#/team"><CountUp value={d.teamMembers} pad={2} className="num text-[56px]" /></Tile>
          <Tile label="Average progress" icon="sun" href="#/projects"><ProgressRing value={d.averageProgress} size={86} /></Tile>
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile label="Open tasks" icon="tasks" href="#/tasks"><CountUp value={d.tasks?.open ?? 0} pad={2} className="num text-[44px]" /></Tile>
          <Tile label="Waiting for review" icon="check" href="#/tasks"><CountUp value={d.tasks?.inReview ?? 0} pad={2} className="num text-[44px] text-gold" /></Tile>
          <Tile label="Client requests" icon="requests" href="#/requests"><CountUp value={d.openRequests ?? 0} pad={2} className="num text-[44px]" /></Tile>
          <Tile label="Pending invitations" icon="mail" href="#/invitations"><CountUp value={d.pendingInvitations ?? 0} pad={2} className="num text-[44px]" /></Tile>
        </div>

        <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
          <div className="mb-4 flex items-baseline justify-between"><h2 className="h3">Projects by status</h2><span className="lab">{total} total</span></div>
          <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-cream/[.06]" aria-hidden="true">
            {bars.map(([l, n, c]) => n > 0 && <span key={l} style={{ width: `${(n / Math.max(1, total)) * 100}%`, background: c }} />)}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {bars.map(([l, n, c]) => (
              <a key={l} href="#/projects" className="flex flex-col gap-1 rounded-[4px] border border-[var(--line)] px-4 py-3 transition-colors hover:border-[var(--line-strong)]">
                <span className="font-display text-[26px] font-bold leading-none tracking-[-0.04em]">{n}</span>
                <span className="flex items-center gap-2 text-[13px] text-copy"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{l}</span>
              </a>
            ))}
          </div>
        </RiseItem>

        {projects.data && projects.data.length > 0 && <Orbit projects={projects.data} />}

        <div className="grid gap-6 xl:grid-cols-2">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Coming up</h2>
            {d.upcomingMilestones.length === 0 ? <p className="copy !text-[14px]">No open milestones.</p> : (
              <ol className="flex flex-col">
                {d.upcomingMilestones.map((m) => (
                  <li key={m.id}>
                    <a href={`#/projects/${m.projectId}`} className="flex items-center gap-4 border-b border-[var(--line)] py-3 last:border-0 hover:text-gold">
                      <span className={`w-[64px] shrink-0 font-mono text-[12px] uppercase tracking-[0.08em] ${m.dueOn.slice(0, 10) < today ? 'text-muted' : 'text-gold'}`}>{shortDate(m.dueOn)}</span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{m.title}</span><span className="block truncate text-[12.5px] text-muted">{m.projectName}</span></span>
                      {m.dueOn.slice(0, 10) < today ? <span className="tag text-gold">Overdue</span> : <Icon name="arrow" size={14} className="text-muted" />}
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </RiseItem>
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Latest updates</h2>
            {d.latestUpdates.length === 0 ? <p className="copy !text-[14px]">No updates yet.</p> : (
              <ol className="flex flex-col">
                {d.latestUpdates.map((u) => (
                  <li key={u.id}>
                    <a href={`#/projects/${u.projectId}`} className="flex items-center gap-4 border-b border-[var(--line)] py-3 last:border-0 hover:text-gold">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${u.visibleToClient ? 'bg-gold' : 'border border-[var(--line-strong)]'}`} title={u.visibleToClient ? 'Client sees this' : 'Internal'} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{u.title}</span><span className="block truncate text-[12.5px] text-muted">{u.projectName} · {u.authorName}</span></span>
                      <span className="shrink-0 font-mono text-[11px] text-muted">{shortDate(u.createdAt)}</span>
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </RiseItem>
        </div>
      </Stagger>
    </>
  );
}

function Tile({ label, icon, href, children }: { label: string; icon: string; href: string; children: React.ReactNode }) {
  return (
    <RiseItem>
      <a href={href} className="group flex h-full flex-col justify-between gap-6 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)] md:p-6">
        <span className="flex items-center justify-between">
          <span className="lab">{label}</span>
          <span className="grid h-9 w-9 place-items-center rounded-full border border-[var(--line-strong)] text-muted transition-colors group-hover:border-gold group-hover:text-gold"><Icon name={icon} size={16} /></span>
        </span>
        {children}
      </a>
    </RiseItem>
  );
}

/** Every company orbiting AURIC: a dot per project, filled when completed. */
function Orbit({ projects }: { projects: ProjectSummary[] }) {
  const [hover, setHover] = useState<ProjectSummary | null>(null);
  const companies = useMemo(() => {
    const m = new Map<string, ProjectSummary[]>();
    for (const p of projects) m.set(p.companyName ?? 'Company', [...(m.get(p.companyName ?? 'Company') ?? []), p]);
    return [...m.entries()].sort((x, y) => x[0].localeCompare(y[0]));
  }, [projects]);
  const size = 520;
  const c = size / 2;
  const gap = Math.min(54, (c - 90) / Math.max(1, companies.length));
  return (
    <RiseItem className="grid items-center gap-6 rounded-[8px] border border-[var(--line)] bg-bg p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="relative mx-auto w-full max-w-[520px]">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full" role="img" aria-label="Companies orbiting AURIC">
          {companies.map(([name, ps], i) => {
            const r = 88 + gap * (i + 0.6);
            return (
              <g key={name}>
                <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={0.8} />
                <text x={c} y={c - r - 6} textAnchor="middle" className="fill-[var(--muted)] font-mono" style={{ fontSize: 10, letterSpacing: '0.12em' }}>{name.toUpperCase()}</text>
                {ps.map((p, k) => {
                  const ang = ((k + 0.5) / ps.length) * Math.PI * 2 + i * 0.7 + Math.PI / 5;
                  const x = c + r * Math.cos(ang);
                  const y = c + r * Math.sin(ang);
                  const done = p.status === 'completed';
                  return (
                    <a key={p.id} href={`#/projects/${p.id}`} onMouseEnter={() => setHover(p)} onFocus={() => setHover(p)} aria-label={`${p.name}, ${p.progressPct}%`}>
                      <circle cx={x} cy={y} r={16} fill="transparent" />
                      <circle cx={x} cy={y} r={6.5} fill={done ? 'var(--gold)' : 'var(--ink)'} stroke={done || hover?.id === p.id ? 'var(--gold)' : 'var(--cream)'} strokeWidth={1.3} />
                    </a>
                  );
                })}
              </g>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-gold">
          <div className="sun-stage grid h-[200px] w-[200px] place-items-center" style={{ ['--sun-light' as string]: '0.28' }}><AuricMark size={96} /></div>
        </div>
      </div>
      <div className="min-h-[120px]">
        <h2 className="h3 mb-2">Every company, one view</h2>
        {hover ? (
          <div className="flex flex-col gap-2">
            <span className="font-mono text-[12px] uppercase tracking-[0.08em] text-gold">{hover.companyName}</span>
            <span className="font-display text-[22px] font-bold tracking-[-0.035em]">{hover.name}</span>
            <span className="text-[14px] text-copy">{hover.progressPct}% · due {shortDate(hover.dueOn)}</span>
          </div>
        ) : (
          <p className="copy !text-[14px]">Each ring is a company. A filled dot is a completed project; an open one is in progress. Point at a dot.</p>
        )}
      </div>
    </RiseItem>
  );
}
