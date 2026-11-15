import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { CLIENT, PEOPLE, PROJECTS, type Project } from '../lib/data';
import { day, relDays } from '../lib/format';
import { go, projectById, useStore, useThreads } from '../lib/store';
import { Avatar, AvatarStack, EASE, Empty, Icon, PageHead, Progress, Ring, Tag, View } from '../components/ui';
import { Phases, Timeline } from './parts';
import { ThreadView } from './Messages';

/* ── List ──────────────────────────────────────────────────────────────── */

export function ProjectList() {
  const [filter, setFilter] = useState<'active' | 'complete' | 'all'>('active');
  const list = PROJECTS.filter((p) => filter === 'all' || (filter === 'complete' ? p.status === 'complete' : p.status !== 'complete'));
  return (
    <>
      <PageHead eyebrow="Projects" title="Everything we're building with you." />
      <div className="mb-6 flex gap-2" role="tablist" aria-label="Filter projects">
        {(
          [
            ['active', 'Active'],
            ['complete', 'Completed'],
            ['all', 'All'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className="chip">
            {l}
          </button>
        ))}
      </div>

      {/* Header row, desktop only */}
      <div className="lab hidden grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.1fr)_24px] gap-6 border-b border-[var(--line)] px-5 pb-3 !text-[10px] lg:grid">
        <span>Project</span>
        <span>Current milestone</span>
        <span>Progress</span>
        <span>Team</span>
        <span>Delivery</span>
        <span />
      </div>

      {list.length === 0 && (
        <Empty>{PROJECTS.length === 0 ? 'Your AURIC team has not set up a project for you yet. It will appear here as soon as they do.' : 'No projects in this view.'}</Empty>
      )}

      <motion.ul layout className="flex flex-col gap-3 lg:gap-0">
        <AnimatePresence initial={false}>
          {list.map((p) => (
            <motion.li key={p.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              <a href={`#/projects/${p.id}`} className="group panel grid gap-5 p-5 transition-colors hover:border-[var(--line-strong)] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.1fr)_24px] lg:items-center lg:gap-6 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:bg-transparent lg:hover:bg-bg">
                <span className="flex min-w-0 flex-col gap-2">
                  <span className="lab !text-[10px]">{p.category}</span>
                  <span className="font-display text-[20px] font-normal leading-none tracking-[-0.005em] transition-colors group-hover:text-gold">{p.name}</span>
                  <Tag kind="project" status={p.status} />
                </span>
                <span className="text-[14px] text-copy">
                  <span className="lab mb-1 block !text-[10px] lg:hidden">Now</span>
                  {p.milestone}
                </span>
                <span className="flex items-center gap-3">
                  <Progress value={p.progress} className="flex-1" />
                  <span className="w-[42px] text-right font-mono text-[13px] text-cream">{p.progress}%</span>
                </span>
                <span className="flex items-center justify-between gap-4 lg:contents">
                  <AvatarStack ids={p.team.map((t) => t.id)} />
                  <span className="text-[14px]">
                    {day(p.due)}
                    <span className="block text-[12.5px] text-muted">{p.status === 'complete' ? 'Delivered' : relDays(p.due)}</span>
                  </span>
                </span>
                <Icon name="arrow" size={16} className="hidden text-muted transition-colors group-hover:text-gold lg:block" />
              </a>
            </motion.li>
          ))}
        </AnimatePresence>
      </motion.ul>
    </>
  );
}

/* ── Detail ────────────────────────────────────────────────────────────── */

const TABS = [
  ['overview', 'Overview'],
  ['plan', 'Plan'],
  ['timeline', 'Timeline'],
  ['team', 'Team'],
  ['deliverables', 'Deliverables'],
  ['conversation', 'Conversation'],
  ['history', 'History'],
] as const;

function OverviewTab({ p }: { p: Project }) {
  const done = p.tasks.filter((t) => t.done).length;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="flex flex-col gap-8">
        <section className="flex flex-col gap-3">
          <h3 className="lab">About this project</h3>
          <p className="font-display text-[19px] font-medium leading-[1.4] tracking-[-0.005em] text-cream md:text-[22px]">{p.summary}</p>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="lab mb-2">Objectives</h3>
          {p.objectives.map((o, i) => (
            <div key={o} className="flex gap-4 border-t border-[var(--line)] py-4">
              <span className="font-mono text-[12px] text-gold">{String(i + 1).padStart(2, '0')}</span>
              <span className="text-[15px] leading-[1.5]">{o}</span>
            </div>
          ))}
        </section>
      </div>
      <aside className="panel flex flex-col gap-6 p-5 md:p-6">
        <div className="flex items-center gap-5">
          <span className="relative grid place-items-center">
            <Ring value={p.progress} size={84} />
            <span className="num absolute text-[20px]">{p.progress}%</span>
          </span>
          <span className="flex flex-col gap-1">
            <span className="lab !text-[10px]">Progress</span>
            <span className="text-[14px] text-copy">
              {done} of {p.tasks.length} tasks done
            </span>
          </span>
        </div>
        <Phases phases={p.phases} />
        <dl className="flex flex-col">
          {[
            ['Current milestone', p.milestone],
            ['Started', day(p.start)],
            ['Delivery', `${day(p.due)}${p.status === 'complete' ? '' : ` · ${relDays(p.due)}`}`],
            ['Your contact', PEOPLE[p.team[0].id].name],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-t border-[var(--line)] py-3 text-[14px]">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  );
}

function PlanTab({ p }: { p: Project }) {
  const [mine, setMine] = useState(false);
  return (
    <div className="flex flex-col gap-8">
      <div className="flex gap-2" role="tablist" aria-label="Filter tasks">
        <button role="tab" aria-selected={!mine} onClick={() => setMine(false)} className="chip">
          All tasks
        </button>
        <button role="tab" aria-selected={mine} onClick={() => setMine(true)} className="chip">
          Yours
        </button>
      </div>
      {p.phases.map((ph) => {
        const tasks = p.tasks.filter((t) => t.phase === ph.name && (!mine || t.owner === CLIENT.user.id));
        if (!tasks.length) return null;
        return (
          <section key={ph.name}>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h3 className="h3">{ph.name}</h3>
              <span className="lab !text-[10px]">
                {day(ph.from)} – {day(ph.to)} · {ph.status === 'done' ? 'Done' : ph.status === 'active' ? 'Now' : 'Next'}
              </span>
            </div>
            <ul>
              {tasks.map((t) => (
                <li key={t.title} className="flex items-center gap-4 border-t border-[var(--line)] py-[14px]">
                  <span className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[3px] border ${t.done ? 'border-gold bg-gold text-[#141414]' : 'border-[var(--line-strong)]'}`} aria-label={t.done ? 'Done' : 'Open'}>
                    {t.done && <Icon name="check" size={12} />}
                  </span>
                  <span className={`min-w-0 flex-1 text-[15px] ${t.done ? 'text-muted line-through decoration-[rgba(244,241,232,.25)]' : ''}`}>
                    {t.title}
                    {t.owner === CLIENT.user.id && !t.done && <span className="tag ml-3 !text-[9.5px] text-cream">Yours</span>}
                  </span>
                  <span className="hidden text-[13px] text-muted sm:inline">{day(t.due)}</span>
                  <Avatar id={t.owner} size={26} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ConversationTab({ projectId }: { projectId: string }) {
  const threads = useThreads();
  const thread = threads.find((t) => t.projectId === projectId);
  return thread ? <ThreadView thread={thread} compact /> : <Empty>Loading the conversation…</Empty>;
}

function TeamTab({ p }: { p: Project }) {
  return (
    <div className="grid gap-px overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2">
      {p.team.map((m, i) => {
        const person = PEOPLE[m.id];
        const open = p.tasks.filter((t) => t.owner === m.id && !t.done).length;
        return (
          <div key={m.id} className="flex flex-col gap-4 bg-ink p-5 md:p-6">
            <div className="flex items-center gap-4">
              <Avatar id={m.id} size={48} />
              <div className="min-w-0">
                <div className="font-display text-[17px] font-normal tracking-[-0.005em]">{person.name}</div>
                <div className="text-[13px] text-muted">{person.role}</div>
              </div>
              {i === 0 && <span className="tag ml-auto !text-[9.5px] text-gold">Main contact</span>}
            </div>
            <p className="text-[14.5px] leading-[1.5] text-copy">{m.responsibility}</p>
            <span className="lab !text-[10px]">{open ? `${open} open task${open > 1 ? 's' : ''}` : 'No open tasks'}</span>
          </div>
        );
      })}
    </div>
  );
}

function DeliverablesTab({ p }: { p: Project }) {
  const { s } = useStore();
  const list = s.deliverables.filter((d) => d.projectId === p.id);
  if (!list.length) return <Empty>No deliverables yet. They appear here as soon as the team shares them.</Empty>;
  return (
    <ul>
      {list.map((d) => (
        <li key={d.id} className="border-t border-[var(--line)]">
          <a href={`#/deliverables/${d.id}`} className="group flex flex-wrap items-center gap-x-5 gap-y-2 py-4">
            <span className="lab w-[78px] !text-[10px]">{d.kind}</span>
            <span className="min-w-0 flex-1 text-[15px] transition-colors group-hover:text-gold">
              {d.title} <span className="text-muted">v{d.versions[0].v}</span>
            </span>
            <Tag kind="deliverable" status={d.status} />
            <Icon name="arrow" size={16} className="text-muted group-hover:text-gold" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function HistoryTab({ p }: { p: Project }) {
  return (
    <ol className="max-w-[760px]">
      {p.revisions.map((r, i) => (
        <li key={i} className="relative flex gap-4 pb-7 last:pb-0">
          {i < p.revisions.length - 1 && <span className="absolute left-[13px] top-[34px] h-[calc(100%-30px)] w-px bg-[var(--line-strong)]" />}
          <Avatar id={r.who} size={28} />
          <div className="flex flex-col gap-1 pt-[3px]">
            <span className="text-[15px] leading-[1.5]">{r.change}</span>
            <span className="text-[12.5px] text-muted">
              {r.who === CLIENT.user.id ? 'You' : PEOPLE[r.who].name} · {day(r.date)}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ProjectDetail({ id, tab }: { id: string; tab: string }) {
  useStore(); // re-render when the registries are reloaded
  const p = projectById(id);
  if (!p) {
    return (
      <Empty>
        That project isn't in your workspace. <a className="text-gold" href="#/projects">Back to projects</a>
      </Empty>
    );
  }
  const current = TABS.some(([k]) => k === tab) ? tab : 'overview';

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <a href="#/projects" className="lab inline-flex items-center gap-2 transition-colors hover:!text-gold">
          <Icon name="back" size={14} /> Projects
        </a>
        <label className="flex items-center gap-2">
          <span className="lab !text-[10px]">Switch</span>
          <select value={p.id} onChange={(e) => go(`#/projects/${e.target.value}/${current}`)} className="field !min-h-[36px] !w-auto !py-1 pr-8 text-[13.5px]">
            {PROJECTS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <header className="mb-6 flex flex-wrap items-end justify-between gap-5">
        <div className="flex min-w-0 flex-col gap-3">
          <span className="lab !text-gold">{p.category}</span>
          <h1 className="h1">{p.name}</h1>
          <span className="flex flex-wrap items-center gap-4">
            <Tag kind="project" status={p.status} />
            <AvatarStack ids={p.team.map((t) => t.id)} size={24} />
          </span>
        </div>
        <div className="flex gap-2">
          {p.status !== 'complete' && (
            <a href={`#/requests/new?project=${p.id}`} className="btn btn-gold">
              <Icon name="plus" size={16} /> Request a change
            </a>
          )}
        </div>
      </header>

      <div role="tablist" aria-label="Project sections" className="no-scrollbar sticky top-[60px] z-20 -mx-4 mb-8 flex gap-6 overflow-x-auto border-b border-[var(--line)] bg-ink px-4 md:top-[72px] md:-mx-0 md:px-0">
        {TABS.map(([k, l]) => (
          <a key={k} role="tab" aria-selected={current === k} href={`#/projects/${p.id}/${k}`} className="tab">
            {l}
            {current === k && <motion.span layoutId="pd-tab" className="absolute inset-x-0 bottom-0 h-[2px] bg-gold" transition={{ duration: 0.35, ease: EASE }} />}
          </a>
        ))}
      </div>

      <View k={p.id + current}>
        {current === 'overview' && <OverviewTab p={p} />}
        {current === 'plan' && <PlanTab p={p} />}
        {current === 'timeline' && (
          <div className="panel p-5 md:p-6">
            <Timeline phases={p.phases} milestones={p.milestones} start={p.start} due={p.due} />
          </div>
        )}
        {current === 'team' && <TeamTab p={p} />}
        {current === 'deliverables' && <DeliverablesTab p={p} />}
        {current === 'conversation' && <ConversationTab projectId={p.id} />}
        {current === 'history' && <HistoryTab p={p} />}
      </View>
    </>
  );
}
