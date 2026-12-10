import { Avatar, Icon } from '../ui';
import { SunMark } from '../Sun';
import { ProgressRing, RiseItem } from '../motion/Motion';
import { StatusPill, shortDate } from '../../internal/kit';
import type { Attachment, Milestone, ProjectSummary, TeamMember, Update } from '../../lib/types';
import { Attachments } from '../Attachments';

/*
 * Pieces every project screen shares, for admins, team members and clients alike: the sun and ring for progress,
 * the key facts, the team, milestones and updates.
 */

/** The AURIC sun, lit by progress: the core when the project has started, one ray per twelfth of progress. */
export function ProgressSun({ progress, started, size = 180 }: { progress: number; started: boolean; size?: number }) {
  const lit = Math.round((progress / 100) * 12);
  const rays = Array.from({ length: 12 }, (_, i) => ({
    ray: i + 1,
    phase: (['Dawn', 'Rise', 'Noon', 'Radiate'] as const)[Math.floor(i / 3)]!,
    milestoneId: String(i),
    title: '',
    service: null,
    long: i % 2 === 0,
    lit: i < lit,
    litAt: null,
    dueOn: '',
    deliverable: null,
  }));
  return (
    <div className="sun-stage" style={{ ['--sun-light' as string]: String(0.04 + 0.2 * (progress / 100)) }}>
      <SunMark sun={{ rays, coreLit: started || progress > 0 }} size={size} />
    </div>
  );
}

export const isStarted = (p: { startOn: string | null; status: string }) => p.status !== 'planning' || (!!p.startOn && p.startOn.slice(0, 10) <= new Date().toISOString().slice(0, 10));

/** A project as a card: ring, name, company, status, due date, team. */
export function ProjectCard({ p, href, showCompany = false }: { p: ProjectSummary; href: string; showCompany?: boolean }) {
  return (
    <RiseItem>
      <a href={href} data-cursor="view" className="group flex h-full flex-col gap-5 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)]">
        <span className="flex items-center justify-between gap-3">
          <span className="truncate font-mono text-[11px] uppercase tracking-[0.1em] text-muted">{showCompany && p.companyName ? p.companyName : `Mission ${String(p.missionNo ?? 0).padStart(3, '0')}`}</span>
          <StatusPill value={p.status} />
        </span>
        <span className="flex items-center gap-4">
          <ProgressRing value={p.progressPct} size={80} />
          <span className="min-w-0">
            <span className="lab block !text-[10px]">{p.kind}</span>
            <span className="block font-display text-[21px] font-bold leading-[1.05] tracking-[-0.035em] transition-colors group-hover:text-gold">{p.name}</span>
          </span>
        </span>
        {p.description && <span className="line-clamp-2 text-[13.5px] leading-[1.45] text-copy">{p.description}</span>}
        <span className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
          <span className="flex -space-x-[7px]">
            {p.team.slice(0, 5).map((t) => (
              <Avatar key={t.userId} name={t.name} size={26} ring title={`${t.name}, ${t.responsibility}`} />
            ))}
            {p.team.length === 0 && <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">No team yet</span>}
          </span>
          <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
            <Icon name="calendar" size={13} /> {p.status === 'completed' ? 'Done' : shortDate(p.dueOn)}
          </span>
        </span>
      </a>
    </RiseItem>
  );
}

/** Status, progress and the two dates, at a glance. */
export function KeyFacts({ p }: { p: { status: string; progressPct: number; startOn: string | null; dueOn: string | null } }) {
  const facts: [string, React.ReactNode][] = [
    ['Status', <StatusPill key="s" value={p.status} />],
    ['Progress', <span key="p" className="font-display text-[22px] font-bold tracking-[-0.04em] text-gold">{p.progressPct}%</span>],
    ['Started', shortDate(p.startOn)],
    ['Expected', shortDate(p.dueOn)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--line)] sm:grid-cols-4">
      {facts.map(([k, v]) => (
        <div key={k} className="flex flex-col gap-2 bg-bg p-4">
          <dt className="lab !text-[10px]">{k}</dt>
          <dd className="text-[15px]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TeamList({ team, onRemove, canRemove }: { team: TeamMember[]; onRemove?: (userId: string) => void; canRemove?: (t: TeamMember) => boolean }) {
  if (!team.length) return <p className="copy !text-[14px]">No team assigned yet.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {team.map((t) => (
        <li key={t.userId} className="flex items-center gap-3 rounded-[8px] border border-[var(--line)] bg-ink p-3">
          <Avatar name={t.name} size={38} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-medium">{t.name}</span>
            <span className="block truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold">{t.responsibility}</span>
          </span>
          {onRemove && (canRemove?.(t) ?? true) && (
            <button className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:text-gold" aria-label={`Remove ${t.name}`} onClick={() => onRemove(t.userId)}>
              <Icon name="close" size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Milestones on a line: filled when done, ringed when next. */
export function MilestoneLine({ milestones, onToggle, onRemove, files, onAttach, onDetach, showVisibility = false, busy = false }: {
  milestones: Milestone[];
  onToggle?: (m: Milestone) => void;
  onRemove?: (m: Milestone) => void;
  /** Files attached to each milestone, by milestone id (only what the viewer may see). */
  files?: Record<string, Attachment[]>;
  /** Attach a file to a milestone (managers). */
  onAttach?: (m: Milestone, file: File) => void;
  /** Take a file off its milestone. */
  onDetach?: (f: Attachment) => void;
  /** Staff: show whether the client sees each file. */
  showVisibility?: boolean;
  busy?: boolean;
}) {
  if (!milestones.length) return <p className="copy !text-[14px]">No milestones yet.</p>;
  const nextId = milestones.find((m) => !m.completedAt)?.id;
  return (
    <ol className="relative flex flex-col gap-0 border-l border-[var(--line-strong)] pl-6">
      {milestones.map((m) => {
        const done = !!m.completedAt;
        const next = m.id === nextId;
        return (
          <li key={m.id} className="relative flex flex-wrap items-center justify-between gap-3 py-3">
            <span className={`absolute -left-[31px] top-1/2 h-[12px] w-[12px] -translate-y-1/2 rounded-full border-2 ${done ? 'border-gold bg-gold' : next ? 'border-gold bg-ink' : 'border-[var(--line-strong)] bg-ink'}`} />
            <span className="min-w-0">
              <span className={`block text-[14.5px] ${done ? 'text-muted line-through' : ''}`}>{m.title}</span>
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
                {done ? `Done ${shortDate(m.completedAt)}` : `Due ${shortDate(m.dueOn)}`}
                {next && <span className="text-gold"> · next</span>}
              </span>
            </span>
            {(onToggle || onRemove) && (
              <span className="flex shrink-0 gap-1">
                {onToggle && (
                  <button className={`grid h-8 w-8 place-items-center rounded-full border transition-colors ${done ? 'border-gold bg-gold text-[#141414]' : 'border-[var(--line-strong)] text-muted hover:border-gold hover:text-gold'}`} aria-label={done ? `Reopen ${m.title}` : `Mark ${m.title} done`} onClick={() => onToggle(m)}>
                    <Icon name="check" size={14} />
                  </button>
                )}
                {onRemove && (
                  <button className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:text-gold" aria-label={`Delete ${m.title}`} onClick={() => onRemove(m)}>
                    <Icon name="close" size={13} />
                  </button>
                )}
              </span>
            )}
            {(files?.[m.id]?.length || onAttach) && (
              <div className="basis-full">
                <Attachments files={files?.[m.id] ?? []} canAdd={!!onAttach} onAdd={(f) => onAttach?.(m, f)} onDetach={onDetach} showVisibility={showVisibility} busy={busy} label="Files" />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function UpdateList({ updates, showVisibility = false, onPublish }: { updates: Update[]; showVisibility?: boolean; onPublish?: (u: Update) => void }) {
  if (!updates.length) return <p className="copy !text-[14px]">No updates yet.</p>;
  return (
    <ol className="flex flex-col gap-3">
      {updates.map((u) => (
        <li key={u.id} className={`rounded-[8px] border p-4 ${u.visibleToClient || !showVisibility ? 'border-[var(--line)] bg-ink' : 'border-dashed border-[var(--line-strong)] bg-ink'}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Avatar name={u.authorName} size={24} />
              <span className="text-[13px] text-muted">{u.authorName} · {shortDate(u.createdAt)}</span>
            </span>
            {showVisibility && (
              <span className={`font-mono text-[10.5px] uppercase tracking-[0.1em] ${u.visibleToClient ? 'text-gold' : 'text-muted'}`}>{u.visibleToClient ? 'Client sees this' : 'Internal'}</span>
            )}
          </div>
          <div className="text-[15px] font-medium">{u.title}</div>
          <p className="mt-1 whitespace-pre-wrap text-[14px] leading-[1.55] text-copy">{u.body}</p>
          {onPublish && !u.visibleToClient && (
            <button className="btn btn-line mt-3 !min-h-[32px] !px-3 text-[12.5px]" onClick={() => onPublish(u)}>Share with client</button>
          )}
        </li>
      ))}
    </ol>
  );
}
