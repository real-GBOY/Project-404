import { useEffect, useRef, useState } from 'react';
import { Empty, Icon, PageHead } from '../../components/ui';
import { ProgressRing, RiseItem, Stagger } from '../../components/motion/Motion';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { del, ErrorNote, Field, Loading, patch, post, shortDate, StatusPill, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import SunSetup from './SunSetup';
import { Select } from '../../components/Select';

type Project = { id: string; name: string; kind: string; status: string; progressPct: number; dueOn: string | null; summary: string; missionNo?: number | null };

export function WorkProjects() {
  const { can, ctx } = useInternal();
  const { data, error, loading, reload } = useLoad<Project[]>('/workspace/projects');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', kind: 'other', summary: '', dueOn: '' });
  const { act, busy } = useAct();

  return (
    <>
      <PageHead eyebrow={ctx.organizationName} title="Projects">
        {can('create:project') && <button className="btn btn-gold" onClick={() => setOpen(!open)}>{open ? 'Close' : 'New project'}</button>}
      </PageHead>
      {open && (
        <form className="panel mb-8 grid gap-4 p-5 md:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          void act(() => post('/workspace/projects', { name: f.name.trim(), kind: f.kind, summary: f.summary.trim(), ...(f.dueOn ? { dueOn: f.dueOn } : {}) }), 'Project created.', async () => { setOpen(false); setF({ name: '', kind: 'other', summary: '', dueOn: '' }); await reload(); });
        }}>
          <Field label="Name"><input className="field" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Type">
            <Select className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              {['video', 'design', 'content', 'website', 'app', 'system', 'strategy', 'other'].map((k) => <option key={k}>{k}</option>)}
            </Select>
          </Field>
          <Field label="Summary"><textarea className="field min-h-[80px]" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
          <Field label="Due"><input className="field" type="date" value={f.dueOn} onChange={(e) => setF({ ...f, dueOn: e.target.value })} /></Field>
          <div><button className="btn btn-gold" disabled={busy || !f.name.trim()}>Create project</button></div>
        </form>
      )}
      {loading && !data ? <Loading what="Loading projects" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? <Empty>No projects for this client yet.</Empty> : (
        <Stagger className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" step={0.06}>
          {data.map((p) => (
            <RiseItem key={p.id}>
              <a href={`#/work/projects/${p.id}`} data-cursor="view" className="group flex h-full flex-col gap-5 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)]">
                <span className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Mission {String(p.missionNo ?? 0).padStart(3, '0')}</span>
                  <StatusPill value={p.status} />
                </span>
                <span className="flex items-center gap-4">
                  <ProgressRing value={p.progressPct} size={76} />
                  <span className="min-w-0">
                    <span className="lab block !text-[10px]">{p.kind}</span>
                    <span className="block truncate font-display text-[20px] font-bold leading-[1.05] tracking-[-0.035em] transition-colors group-hover:text-gold">{p.name}</span>
                  </span>
                </span>
                <span className="mt-auto flex items-center gap-2 border-t border-[var(--line)] pt-3 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
                  <Icon name="calendar" size={13} /> {shortDate(p.dueOn)}
                </span>
              </a>
            </RiseItem>
          ))}
        </Stagger>
      )}
    </>
  );
}

type Detail = Project & {
  missionNo: number | null;
  contractSignedOn: string | null;
  coreServices: string[] | string;
  phases: { id: string; name: string; status: string }[];
  milestones: { id: string; title: string; dueOn: string; completedAt: string | null; phaseId: string | null; ray: number | null; service: string | null; deliverableId: string | null }[];
  tasks: { id: string; title: string; phaseId: string | null; ownerUserId: string | null; dueOn: string | null; completedAt: string | null; clientVisible: boolean }[];
  team: { userId: string; memberRole: string; kind: string; displayName: string }[];
};
type Activity = { id: string; actorId: string; kind: string; text: string; createdAt: string; clientVisible: boolean };
type OrgMember = { userId: string; email: string; displayName: string; kind: string; roles: string[] };

const TABS = ['sun', 'plan', 'team', 'conversation', 'activity'] as const;

export function ProjectDetail({ id }: { id: string }) {
  const { can } = useInternal();
  const proj = useLoad<Detail>(`/workspace/projects/${id}`);
  const [tab, setTab] = useState<(typeof TABS)[number]>('sun');
  const { act } = useAct();

  if (proj.loading && !proj.data) return <Loading what="Loading project" />;
  if (proj.error || !proj.data) return <ErrorNote message={proj.error ?? 'Project not found.'} retry={proj.reload} />;
  const p = proj.data;

  return (
    <>
      <a href="#/work/projects" className="lab mb-5 inline-block hover:!text-gold">← Projects</a>
      <PageHead eyebrow={`Mission ${String(p.missionNo ?? 0).padStart(3, '0')} · ${p.kind}`} title={p.name}>
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-muted">{p.progressPct}% · due {shortDate(p.dueOn)}</span>
          {can('update:project') ? (
            <Select className="field !min-h-[40px] w-auto" aria-label="Status" value={p.status} onChange={(e) => void act(() => patch(`/workspace/projects/${id}`, { status: e.target.value }), 'Status updated.', proj.reload)}>
              {['on-track', 'in-review', 'waiting', 'complete'].map((s) => <option key={s}>{s}</option>)}
            </Select>
          ) : <StatusPill value={p.status} />}
        </div>
      </PageHead>
      {p.summary && <p className="copy mb-6 max-w-[70ch]">{p.summary}</p>}

      <div role="tablist" className="mb-6 flex gap-2">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className="chip capitalize" onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'sun' && (
        <SunSetup
          projectId={id}
          milestones={p.milestones}
          contractSignedOn={p.contractSignedOn}
          coreServices={Array.isArray(p.coreServices) ? p.coreServices : JSON.parse(p.coreServices || '[]')}
          reloadProject={proj.reload}
        />
      )}
      {tab === 'plan' && <Plan p={p} reload={proj.reload} />}
      {tab === 'team' && <Team p={p} reload={proj.reload} />}
      {tab === 'conversation' && <StaffThread projectId={id} />}
      {tab === 'activity' && <ActivityTab id={id} />}
    </>
  );
}

function Plan({ p, reload }: { p: Detail; reload: () => Promise<void> }) {
  const { can } = useInternal();
  const { act, busy } = useAct();
  const [phase, setPhase] = useState('');
  const [ms, setMs] = useState({ title: '', dueOn: '', phaseId: '' });
  const [task, setTask] = useState({ title: '', phaseId: '', ownerUserId: '', dueOn: '', clientVisible: true });
  const phaseName = new Map(p.phases.map((x) => [x.id, x.name]));

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <section className="panel p-5 md:p-6">
        <h2 className="h3 mb-4">Phases and milestones</h2>
        <ul className="mb-4">
          {p.phases.map((ph) => (
            <li key={ph.id} className="flex items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-[14.5px]">
              <span>{ph.name}</span>
              {can('manage:milestone') ? (
                <Select className="field !min-h-[34px] w-auto text-[13px]" aria-label={`${ph.name} status`} value={ph.status} onChange={(e) => void act(() => patch(`/workspace/projects/phases/${ph.id}`, { status: e.target.value }), 'Phase updated.', reload)}>
                  {['next', 'active', 'done'].map((s) => <option key={s}>{s}</option>)}
                </Select>
              ) : <StatusPill value={ph.status} />}
            </li>
          ))}
          {p.phases.length === 0 && <li className="copy !text-[14px]">No phases yet.</li>}
        </ul>
        {can('manage:milestone') && (
          <form className="mb-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void act(() => post(`/workspace/projects/${p.id}/phases`, { name: phase.trim() }), 'Phase added.', async () => { setPhase(''); await reload(); }); }}>
            <input className="field" placeholder="New phase" value={phase} onChange={(e) => setPhase(e.target.value)} required />
            <button className="btn btn-line" disabled={busy}>Add</button>
          </form>
        )}
        <h3 className="lab mb-2">Milestones</h3>
        <ul className="mb-4">
          {p.milestones.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-[14.5px]">
              <label className="flex items-center gap-3">
                <input type="checkbox" checked={!!m.completedAt} disabled={!can('manage:milestone') || busy} onChange={(e) => void act(() => patch(`/workspace/projects/milestones/${m.id}`, { completed: e.target.checked }), e.target.checked ? 'Milestone reached.' : 'Milestone reopened.', reload)} />
                <span className={m.completedAt ? 'text-muted line-through' : ''}>{m.title}</span>
              </label>
              <span className="text-[12.5px] text-muted">{shortDate(m.dueOn)}</span>
            </li>
          ))}
          {p.milestones.length === 0 && <li className="copy !text-[14px]">No milestones yet.</li>}
        </ul>
        {can('manage:milestone') && (
          <form className="grid gap-2 sm:grid-cols-[1fr_150px_auto]" onSubmit={(e) => { e.preventDefault(); void act(() => post(`/workspace/projects/${p.id}/milestones`, { title: ms.title.trim(), dueOn: ms.dueOn, ...(ms.phaseId ? { phaseId: ms.phaseId } : {}) }), 'Milestone added.', async () => { setMs({ title: '', dueOn: '', phaseId: '' }); await reload(); }); }}>
            <input className="field" placeholder="New milestone" value={ms.title} onChange={(e) => setMs({ ...ms, title: e.target.value })} required />
            <input className="field" type="date" value={ms.dueOn} onChange={(e) => setMs({ ...ms, dueOn: e.target.value })} required />
            <button className="btn btn-line" disabled={busy}>Add</button>
          </form>
        )}
      </section>

      <section className="panel p-5 md:p-6">
        <h2 className="h3 mb-1">Tasks</h2>
        <p className="mb-4 text-[13px] text-muted">Tasks marked internal never appear to the client.</p>
        <ul className="mb-5">
          {p.tasks.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-[14.5px]">
              <label className="flex min-w-0 items-center gap-3">
                <input type="checkbox" checked={!!t.completedAt} disabled={!can('update:task') || busy} onChange={(e) => void act(() => patch(`/workspace/projects/tasks/${t.id}`, { completed: e.target.checked }), e.target.checked ? 'Task completed.' : 'Task reopened.', reload)} />
                <span className="min-w-0"><span className={`block truncate ${t.completedAt ? 'text-muted line-through' : ''}`}>{t.title}</span>
                  <span className="block text-[12px] text-muted">{t.phaseId ? phaseName.get(t.phaseId) : 'No phase'} · {p.team.find((m) => m.userId === t.ownerUserId)?.displayName ?? 'Unassigned'} · {shortDate(t.dueOn)}</span></span>
              </label>
              {can('update:task') ? (
                <button className={`tag shrink-0 ${t.clientVisible ? 'text-cream' : 'text-gold'}`} title="Toggle client visibility" disabled={busy} onClick={() => void act(() => patch(`/workspace/projects/tasks/${t.id}`, { clientVisible: !t.clientVisible }), t.clientVisible ? 'Task is now internal.' : 'Task is now visible to the client.', reload)}>
                  {t.clientVisible ? 'Client sees' : 'Internal'}
                </button>
              ) : <span className="tag">{t.clientVisible ? 'Client sees' : 'Internal'}</span>}
            </li>
          ))}
          {p.tasks.length === 0 && <li className="copy !text-[14px]">No tasks yet.</li>}
        </ul>
        {can('create:task') && (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act(() => post(`/workspace/projects/${p.id}/tasks`, { title: task.title.trim(), clientVisible: task.clientVisible, ...(task.phaseId ? { phaseId: task.phaseId } : {}), ...(task.ownerUserId ? { ownerUserId: task.ownerUserId } : {}), ...(task.dueOn ? { dueOn: task.dueOn } : {}) }), 'Task added.', async () => { setTask({ title: '', phaseId: '', ownerUserId: '', dueOn: '', clientVisible: true }); await reload(); }); }}>
            <div className="sm:col-span-2"><input className="field" placeholder="New task" value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} required /></div>
            <Select className="field" aria-label="Phase" value={task.phaseId} onChange={(e) => setTask({ ...task, phaseId: e.target.value })}><option value="">No phase</option>{p.phases.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Select className="field" aria-label="Owner" value={task.ownerUserId} onChange={(e) => setTask({ ...task, ownerUserId: e.target.value })}><option value="">Unassigned</option>{p.team.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}</Select>
            <input className="field" type="date" aria-label="Due" value={task.dueOn} onChange={(e) => setTask({ ...task, dueOn: e.target.value })} />
            <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={task.clientVisible} onChange={(e) => setTask({ ...task, clientVisible: e.target.checked })} /> Visible to the client</label>
            <div><button className="btn btn-line" disabled={busy}>Add task</button></div>
          </form>
        )}
      </section>
    </div>
  );
}

function Team({ p, reload }: { p: Detail; reload: () => Promise<void> }) {
  const { can } = useInternal();
  const { act, busy } = useAct();
  const people = useLoad<OrgMember[]>(can('manage_team:project') ? '/workspace/members' : null);
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('');
  const onTeam = new Set(p.team.map((m) => m.userId));

  return (
    <section className="panel max-w-[760px] p-5 md:p-6">
      <h2 className="h3 mb-4">Project team</h2>
      <ul className="mb-6">
        {p.team.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-[14.5px] last:border-0">
            <span><span className="font-medium">{m.displayName}</span><span className="block text-[12.5px] text-muted">{m.memberRole} · {m.kind === 'staff' ? 'AURIC' : 'Client'}</span></span>
            {can('manage_team:project') && <button className="btn btn-ghost !min-h-[32px] text-[13px]" disabled={busy} onClick={() => void act(() => del(`/workspace/projects/${p.id}/team/${m.userId}`), 'Removed from the project.', reload)}>Remove</button>}
          </li>
        ))}
      </ul>
      {can('manage_team:project') && (
        <form className="grid gap-3 border-t border-[var(--line)] pt-5 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); void act(() => post(`/workspace/projects/${p.id}/team`, { userId, memberRole: role.trim() }), 'Added to the project.', async () => { setUserId(''); setRole(''); await reload(); }); }}>
          <Select className="field" aria-label="Person" required value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Add a person…</option>
            {(people.data ?? []).filter((m) => !onTeam.has(m.userId)).map((m) => <option key={m.userId} value={m.userId}>{m.displayName} · {m.kind === 'staff' ? 'AURIC' : 'Client'}</option>)}
          </Select>
          <input className="field" placeholder="Role on this project" required value={role} onChange={(e) => setRole(e.target.value)} />
          <button className="btn btn-line" disabled={busy}>Add</button>
          {people.error && <p className="text-[13px] text-gold sm:col-span-3">{people.error}</p>}
          <p className="text-[12.5px] text-muted sm:col-span-3">Only people already given access to this client appear here. Give staff access from the client page in the AURIC workspace.</p>
        </form>
      )}
    </section>
  );
}

function ActivityTab({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad<Activity[]>(`/workspace/projects/${id}/activity`);
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorNote message={error} retry={reload} />;
  return (
    <ul className="panel max-w-[820px]">
      {(data ?? []).map((a, i) => (
        <li key={i} className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-3 text-[14.5px] last:border-0">
          <span>{a.text}</span>
          <span className="shrink-0 text-right text-[12px] text-muted">{shortDate(a.createdAt)}{!a.clientVisible && <span className="block text-gold">Internal</span>}</span>
        </li>
      ))}
      {data?.length === 0 && <li className="copy p-5 !text-[14px]">No activity yet.</li>}
    </ul>
  );
}

type Msg = { id: string; senderId: string; body: string; createdAt: string; deletedAt: string | null };

/** The project's shared conversation (Core messaging), read and written from the staff side. */
function StaffThread({ projectId }: { projectId: string }) {
  const { session } = useAuth();
  const { act, busy } = useAct();
  const [conv, setConv] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    const tick = async () => {
      try {
        const c = conv ?? (await api<{ conversationId: string }>(`/workspace/projects/${projectId}/conversation`, { method: 'POST' })).conversationId;
        const [page, conversation] = await Promise.all([
          api<{ messages: Msg[] }>(`/conversations/${c}/messages?limit=100`),
          api<{ members: { userId: string; displayName: string }[] }>(`/conversations/${c}`),
        ]);
        if (!live) return;
        setConv(c);
        setMsgs(page.messages.filter((m) => !m.deletedAt));
        setNames(Object.fromEntries(conversation.members.map((m) => [m.userId, m.displayName])));
        setProblem(null);
      } catch (e) {
        if (live) setProblem(e instanceof Error ? e.message : 'Could not load the conversation.');
      }
    };
    void tick();
    const t = window.setInterval(() => void tick(), 8000);
    return () => { live = false; window.clearInterval(t); };
  }, [projectId, conv]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs.length]);

  const send = () =>
    act(() => api(`/conversations/${conv}/messages`, { method: 'POST', body: { body: text.trim(), clientMessageId: crypto.randomUUID() } }), 'Sent.', async () => {
      setText('');
      const page = await api<{ messages: Msg[] }>(`/conversations/${conv}/messages?limit=100`);
      setMsgs(page.messages.filter((m) => !m.deletedAt));
    });

  if (problem) return <ErrorNote message={problem} />;
  if (!conv) return <Loading what="Opening the conversation" />;
  return (
    <section className="panel flex max-w-[820px] flex-col">
      <p className="border-b border-[var(--line)] px-5 py-3 text-[13px] text-muted">Everyone on this project, including the client's contacts, sees this thread.</p>
      <div className="thin-scroll flex max-h-[460px] min-h-[220px] flex-col gap-5 overflow-y-auto px-5 py-5">
        {msgs.map((m) => (
          <div key={m.id} className="flex flex-col gap-1">
            <span className="text-[12.5px] text-muted"><span className="font-medium text-cream">{m.senderId === session?.user.id ? 'You' : names[m.senderId] ?? 'Team member'}</span> · {new Date(m.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            <p className="whitespace-pre-wrap text-[14.5px] leading-[1.5]">{m.body}</p>
          </div>
        ))}
        {msgs.length === 0 && <p className="copy !text-[14px]">No messages yet.</p>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-[var(--line)] p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send(); }}>
        <input className="field" aria-label="Message" placeholder="Write to the project team" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-gold" disabled={busy || !text.trim()}>Send</button>
      </form>
    </section>
  );
}
