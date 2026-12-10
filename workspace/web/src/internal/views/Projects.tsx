import { useEffect, useMemo, useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { Select } from '../../components/Select';
import { DatePicker } from '../../components/DatePicker';
import { RiseItem, Scramble, Stagger, TitleReveal } from '../../components/motion/Motion';
import { KeyFacts, MilestoneLine, ProgressSun, ProjectCard, TeamList, UpdateList, isStarted } from '../../components/project/ProjectParts';
import { ErrorNote, Field, Loading, STATUS_OPTIONS, del, patch, post, put, useAct, useLoad } from '../kit';
import { TaskList } from './Tasks';
import { DeliverableList, FilesPage } from './Files';
import { useInternal } from '../context';
import type { Attachment, Company, FileItem, Person, ProjectDetail, ProjectStatus, ProjectSummary } from '../../lib/types';
import { uploadFile } from '../../lib/api';

const KINDS = ['website', 'app', 'system', 'design', 'video', 'content', 'strategy', 'other'] as const;
const FILTERS: [ProjectStatus | 'all', string][] = [['all', 'All'], ...STATUS_OPTIONS.map(([v, l]) => [v, l] as [ProjectStatus, string])];

// ── List ────────────────────────────────────────────────────────────────────

export function ProjectList() {
  const { ctx, can } = useInternal();
  const admin = ctx.role === 'admin';
  const { data, error, loading, reload } = useLoad<ProjectSummary[]>('/workspace/projects');
  const [filter, setFilter] = useState<ProjectStatus | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const shown = useMemo(() => (data ?? []).filter((p) => filter === 'all' || p.status === filter), [data, filter]);

  return (
    <>
      <PageHead eyebrow={admin ? `${data?.length ?? 0} across every company` : `${data?.length ?? 0} assigned to you`} title={admin ? 'Projects' : 'My projects'}>
        {can('create:project') && (
          <button className="btn btn-gold" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> New project</button>
        )}
      </PageHead>
      {data && data.length > 0 && (
        <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto" role="group" aria-label="Filter by status">
          {FILTERS.map(([v, l]) => {
            const n = v === 'all' ? data.length : data.filter((p) => p.status === v).length;
            return <button key={v} className="chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l} · {n}</button>;
          })}
        </div>
      )}
      {loading && !data ? <Loading what="Loading projects" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !shown.length ? (
        <Empty>{data?.length ? 'Nothing with this status.' : admin ? 'No projects yet. Create the first one.' : 'You are not assigned to a project yet. An admin will add you.'}</Empty>
      ) : (
        <Stagger key={filter} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => <ProjectCard key={p.id} p={p} href={`#/projects/${p.id}`} showCompany />)}
        </Stagger>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} />}
    </>
  );
}

export function NewProject({ onClose, companyId = '' }: { onClose: () => void; companyId?: string }) {
  const companies = useLoad<Company[]>('/workspace/companies');
  const { act, busy } = useAct();
  const [f, setF] = useState({ companyId, name: '', description: '', kind: 'website', status: 'planning', startOn: '', dueOn: '', managerId: '' });
  const team = useLoad<Person[]>('/workspace/team');
  const managers = (team.data ?? []).filter((t) => t.role === 'project_manager' && t.status !== 'disabled');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  // Pre-choose a company only when there is no doubt (a single active one); otherwise the person picks, so a project
  // never lands in the wrong client's workspace by default.
  useEffect(() => {
    const active = (companies.data ?? []).filter((c) => c.status === 'active');
    if (active.length === 1 && !f.companyId) setF((p) => ({ ...p, companyId: active[0]!.id }));
  }, [companies.data, f.companyId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let id = '';
    const ok = await act(
      async () => {
        const r = (await post('/workspace/projects', { ...f, startOn: f.startOn || null, dueOn: f.dueOn || null, managerId: f.managerId || null })) as { id: string };
        id = r.id;
      },
      'Project created.',
    );
    if (ok) window.location.hash = `#/projects/${id}`;
  };

  return (
    <Sheet open onClose={onClose} label="New project">
      <SheetHead eyebrow="Projects" title="New project" onClose={onClose} />
      {companies.data && companies.data.length === 0 ? (
        <div className="p-6"><Empty>Create a company first, then its projects.</Empty><a className="btn btn-gold mt-4" href="#/companies">Go to companies</a></div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5 p-6">
          <Field label="Company">
            <Select value={f.companyId} onChange={set('companyId')} aria-label="Company" required placeholder="Choose a company">
              {(companies.data ?? []).filter((c) => c.status !== 'archived').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Name"><input className="field" value={f.name} onChange={set('name')} required maxLength={200} /></Field>
          <Field label="Short description" hint="One or two lines the client sees on the project card.">
            <textarea className="field min-h-[84px]" value={f.description} onChange={set('description')} maxLength={2000} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kind">
              <Select value={f.kind} onChange={set('kind')} aria-label="Kind">{KINDS.map((k) => <option key={k} value={k}>{k[0]!.toUpperCase() + k.slice(1)}</option>)}</Select>
            </Field>
            <Field label="Status">
              <Select value={f.status} onChange={set('status')} aria-label="Status">{STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
            </Field>
            <Field label="Start date"><DatePicker value={f.startOn} onChange={set('startOn')} aria-label="Start date" /></Field>
            <Field label="Expected completion"><DatePicker value={f.dueOn} onChange={set('dueOn')} min={f.startOn || undefined} aria-label="Expected completion" /></Field>
          </div>
          <Field label="Project manager" hint={managers.length ? 'They manage this project only; you can change it later.' : 'No project managers yet. Invite one from Work Team, or assign later.'}>
            <Select value={f.managerId} onChange={set('managerId')} placeholder="No project manager yet" aria-label="Project manager">
              <option value="">No project manager yet</option>
              {managers.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            </Select>
          </Field>
          <button className="btn btn-gold self-start" disabled={busy || !f.companyId || !f.name.trim()}>Create project</button>
        </form>
      )}
    </Sheet>
  );
}

// ── Detail ──────────────────────────────────────────────────────────────────

export function ProjectPage({ id }: { id: string }) {
  const { can } = useInternal();
  const { data: p, error, loading, reload } = useLoad<ProjectDetail>(`/workspace/projects/${id}`);
  const projectFiles = useLoad<FileItem[]>(`/workspace/files?projectId=${id}`);
  const { act, busy } = useAct();
  const [editing, setEditing] = useState(false);
  const [filesKey, setFilesKey] = useState(0);
  const milestoneFiles = useMemo(() => groupByMilestone(projectFiles.data ?? []), [projectFiles.data]);
  // Permission says what the role may do; the server also says whether this person manages this project.
  const canEdit = can('update:project') && (p?.canManage ?? false);
  const canTeam = can('manage_team:project') && (p?.canManage ?? false);

  if (loading && !p) return <Loading what="Loading project" />;
  if (error || !p) return <ErrorNote message={error ?? 'Project not found.'} retry={reload} />;

  const quick = (body: Record<string, unknown>, ok: string) => act(() => patch(`/workspace/projects/${p.id}`, body), ok, reload);

  return (
    <>
      <a href="#/projects" className="lab mb-5 inline-flex items-center gap-2 hover:!text-gold"><Icon name="back" size={14} /> Projects</a>
      <section className="mb-8 grid items-center gap-8 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="mx-auto"><ProgressSun progress={p.progressPct} started={isStarted(p)} size={210} /></div>
        <div className="flex min-w-0 flex-col gap-4">
          <Scramble text={`${p.companyName ?? 'Company'} · ${p.kind}`} className="lab !text-gold" />
          <TitleReveal className="h1" lines={[<>{p.name}<span className="text-gold">.</span></>]} />
          {p.description && <p className="copy max-w-[60ch]">{p.description}</p>}
          <KeyFacts p={p} />
          <ManagerLine p={p} onChanged={reload} />
          {canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-[190px]">
                <Select value={p.status} onChange={(e) => void quick({ status: e.target.value }, 'Status updated.')} aria-label="Status" disabled={busy}>
                  {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </div>
              <ProgressSlider value={p.progressPct} onCommit={(v) => void quick({ progressPct: v }, `Progress set to ${v}%.`)} disabled={busy} />
              <button className="btn btn-line" onClick={() => setEditing(true)}><Icon name="edit" size={15} /> Edit details</button>
            </div>
          )}
        </div>
      </section>

      <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" step={0.08}>
        <div className="flex flex-col gap-6">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-3">Overview</h2>
            {p.overview ? <p className="whitespace-pre-wrap text-[15px] leading-[1.65] text-copy">{p.overview}</p> : <p className="copy !text-[14px]">No overview yet.{canEdit && ' Add one under Edit details.'}</p>}
          </RiseItem>
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Updates</h2>
            {can('create:update') && <PostUpdate projectId={p.id} canPublish={can('publish:update')} onPosted={reload} />}
            <UpdateList
              updates={p.updates}
              showVisibility
              onPublish={can('publish:update') && p.canManage ? (u) => {
                if (window.confirm(`Share "${u.title}" with the client? They will see it on their project.`)) void act(() => post(`/workspace/updates/${u.id}/publish`), 'Update shared with the client.', reload);
              } : undefined}
            />
          </RiseItem>
        </div>
        <div className="flex flex-col gap-6">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Team</h2>
            <TeamList
              team={p.team}
              onRemove={canTeam ? (uid) => void act(() => del(`/workspace/projects/${p.id}/team/${uid}`), 'Removed from the project.', reload) : undefined}
              canRemove={(t) => t.projectRole !== 'manager' || can('assign_manager:project')}
            />
            {canTeam && <AssignForm projectId={p.id} taken={p.team.map((t) => t.userId)} onDone={reload} />}
          </RiseItem>
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Milestones</h2>
            <MilestoneLine
              milestones={p.milestones}
              onToggle={canEdit ? (m) => void act(() => patch(`/workspace/projects/milestones/${m.id}`, { done: !m.completedAt }), m.completedAt ? 'Milestone reopened.' : 'Milestone done.', reload) : undefined}
              onRemove={canEdit ? (m) => void act(() => del(`/workspace/projects/milestones/${m.id}`), 'Milestone deleted.', reload) : undefined}
              files={milestoneFiles}
              busy={busy}
              showVisibility
              onDetach={(f) => void act(() => patch(`/workspace/files/${f.id}`, { milestoneId: null }), 'Taken off the milestone. It is still in the project files.', () => { projectFiles.reload(); setFilesKey((k) => k + 1); })}
              onAttach={canEdit && can('upload:project_file') ? (m, file) => {
                const shared = can('share:project_file') && window.confirm(`Share "${file.name}" with the client?\n\nOK: the client sees it on this milestone.\nCancel: AURIC only.`);
                void act(() => uploadFile(`/workspace/projects/${p.id}/files`, file, { milestoneId: m.id, visibility: shared ? 'client' : 'internal' }), shared ? 'File shared on the milestone.' : 'File attached (AURIC only).', () => {
                  projectFiles.reload();
                  setFilesKey((k) => k + 1); // the Files panel below lists it too
                });
              } : undefined}
            />
            {canEdit && <MilestoneForm projectId={p.id} onDone={reload} />}
          </RiseItem>
        </div>
      </Stagger>
      <div className="mt-6 flex flex-col gap-6">
        {can('read:task') && <TaskList projectId={p.id} embedded />}
        <div className="grid gap-6 xl:grid-cols-2">
          <FilesPage key={filesKey} projectId={p.id} embedded onChanged={projectFiles.reload} />
          <DeliverableList projectId={p.id} embedded />
        </div>
      </div>
      {editing && <EditProject p={p} onClose={() => setEditing(false)} onSaved={reload} />}
    </>
  );
}

/** The project's manager; an admin can choose or change them here. */
function ManagerLine({ p, onChanged }: { p: ProjectDetail; onChanged: () => void }) {
  const { can } = useInternal();
  const admin = can('assign_manager:project');
  const team = useLoad<Person[]>(admin ? '/workspace/team' : null);
  const { act, busy } = useAct();
  const managers = (team.data ?? []).filter((t) => t.role === 'project_manager' && t.status !== 'disabled');
  if (!admin) return p.manager ? <p className="text-[14px] text-muted">Project manager: <span className="text-cream">{p.manager.name}</span></p> : null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="lab">Project manager</span>
      <div className="w-[230px]">
        <Select value={p.manager?.userId ?? ''} onChange={(e) => void act(() => put(`/workspace/projects/${p.id}/manager`, { managerId: e.target.value || null }), e.target.value ? 'Project manager set.' : 'Project manager removed.', onChanged)} aria-label="Project manager" disabled={busy} placeholder="None">
          <option value="">None</option>
          {managers.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          {p.manager && !managers.some((m) => m.userId === p.manager!.userId) && <option value={p.manager.userId}>{p.manager.name}</option>}
        </Select>
      </div>
    </div>
  );
}

function ProgressSlider({ value, onCommit, disabled }: { value: number; onCommit: (v: number) => void; disabled: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => v !== value && onCommit(v);
  return (
    <label className="flex min-w-[220px] flex-1 items-center gap-3 rounded-[4px] border border-[var(--line-strong)] px-3 py-2">
      <span className="lab !text-[10px]">Progress</span>
      <input type="range" min={0} max={100} step={5} value={v} disabled={disabled} onChange={(e) => setV(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} className="flex-1 accent-[var(--gold)]" aria-label="Progress" />
      <span className="w-10 text-right font-display text-[15px] font-bold text-gold">{v}%</span>
    </label>
  );
}

function EditProject({ p, onClose, onSaved }: { p: ProjectDetail; onClose: () => void; onSaved: () => void }) {
  const { act, busy } = useAct();
  const [f, setF] = useState({ name: p.name, description: p.description ?? '', overview: p.overview ?? '', kind: p.kind, startOn: p.startOn?.slice(0, 10) ?? '', dueOn: p.dueOn?.slice(0, 10) ?? '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await act(() => patch(`/workspace/projects/${p.id}`, { ...f, startOn: f.startOn || null, dueOn: f.dueOn || null }), 'Project saved.', onSaved);
    if (ok) onClose();
  };
  return (
    <Sheet open onClose={onClose} label="Edit project" wide>
      <SheetHead eyebrow={p.companyName ?? 'Project'} title="Edit details" onClose={onClose} />
      <form onSubmit={submit} className="flex flex-col gap-5 p-6">
        <Field label="Name"><input className="field" value={f.name} onChange={set('name')} required maxLength={200} /></Field>
        <Field label="Short description"><textarea className="field min-h-[72px]" value={f.description} onChange={set('description')} maxLength={2000} /></Field>
        <Field label="Overview" hint="Scope, goals and what's included. The client sees this."><textarea className="field min-h-[180px]" value={f.overview} onChange={set('overview')} maxLength={10000} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Kind"><Select value={f.kind} onChange={set('kind')} aria-label="Kind">{KINDS.map((k) => <option key={k} value={k}>{k[0]!.toUpperCase() + k.slice(1)}</option>)}</Select></Field>
          <Field label="Start date"><DatePicker value={f.startOn} onChange={set('startOn')} aria-label="Start date" /></Field>
          <Field label="Expected completion"><DatePicker value={f.dueOn} onChange={set('dueOn')} min={f.startOn || undefined} aria-label="Expected completion" /></Field>
        </div>
        <button className="btn btn-gold self-start" disabled={busy}>Save</button>
      </form>
    </Sheet>
  );
}

function AssignForm({ projectId, taken, onDone }: { projectId: string; taken: string[]; onDone: () => void }) {
  const staff = useLoad<Person[]>('/workspace/team');
  const { act, busy } = useAct();
  const [userId, setUserId] = useState('');
  const [resp, setResp] = useState('');
  const options = (staff.data ?? []).filter((s) => s.status !== 'disabled' && !taken.includes(s.userId));
  if (staff.data && !options.length) return <p className="mt-4 text-[13px] text-muted">Everyone on the team is already here. <a className="text-gold" href="#/team">Invite someone</a>.</p>;
  return (
    <form
      className="mt-4 grid gap-2 border-t border-[var(--line)] pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => post(`/workspace/projects/${projectId}/team`, { userId, responsibility: resp }), 'Added to the project.', () => {
          setUserId('');
          setResp('');
          onDone();
        });
      }}
    >
      <Select value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Team member" aria-label="Team member">
        {options.map((s) => <option key={s.userId} value={s.userId}>{s.name}</option>)}
      </Select>
      <input className="field" value={resp} onChange={(e) => setResp(e.target.value)} placeholder="Responsibility, e.g. Design lead" maxLength={120} aria-label="Responsibility" />
      <button className="btn btn-gold" disabled={busy || !userId || !resp.trim()}>Assign</button>
    </form>
  );
}

function MilestoneForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const { act, busy } = useAct();
  const [title, setTitle] = useState('');
  const [dueOn, setDueOn] = useState('');
  return (
    <form
      className="mt-4 grid gap-2 border-t border-[var(--line)] pt-4 sm:grid-cols-[minmax(0,1fr)_170px_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => post(`/workspace/projects/${projectId}/milestones`, { title, dueOn }), 'Milestone added.', () => {
          setTitle('');
          setDueOn('');
          onDone();
        });
      }}
    >
      <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New milestone" maxLength={200} aria-label="Milestone title" />
      <DatePicker value={dueOn} onChange={(e) => setDueOn(e.target.value)} aria-label="Due date" />
      <button className="btn btn-line" disabled={busy || !title.trim() || !dueOn}>Add</button>
    </form>
  );
}

function PostUpdate({ projectId, canPublish, onPosted }: { projectId: string; canPublish: boolean; onPosted: () => void }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [visible, setVisible] = useState(false);
  if (!open) return <button className="btn btn-line mb-4" onClick={() => setOpen(true)}><Icon name="plus" size={15} /> Post an update</button>;
  return (
    <form
      className="mb-5 flex flex-col gap-3 rounded-[8px] border border-[var(--line-strong)] bg-ink p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => post(`/workspace/projects/${projectId}/updates`, { title, body, visibleToClient: canPublish && visible }), visible ? 'Update shared with the client.' : 'Internal update posted.', () => {
          setTitle('');
          setBody('');
          setVisible(false);
          setOpen(false);
          onPosted();
        });
      }}
    >
      <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={200} aria-label="Update title" autoFocus />
      <textarea className="field min-h-[110px]" value={body} onChange={(e) => setBody(e.target.value)} placeholder="What happened, what's next" maxLength={10000} aria-label="Update text" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {canPublish ? (
          <label className="flex cursor-pointer items-center gap-3 text-[14px]">
            <button type="button" role="switch" aria-checked={visible} onClick={() => setVisible((v) => !v)} className={`relative h-6 w-11 rounded-full border transition-colors ${visible ? 'border-gold bg-gold' : 'border-[var(--line-strong)]'}`}>
              <span className={`absolute top-[3px] h-4 w-4 rounded-full transition-all ${visible ? 'left-[22px] bg-[#141414]' : 'left-[3px] bg-cream'}`} />
            </button>
            {visible ? <span className="text-gold">Client sees this</span> : <span className="text-muted">Internal only</span>}
          </label>
        ) : <span className="text-[13px] text-muted">Internal only</span>}
        <span className="flex gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn btn-gold" disabled={busy || !title.trim() || !body.trim()}>Post</button>
        </span>
      </div>
    </form>
  );
}

/** Files attached to milestones, by milestone id. */
export function groupByMilestone(files: FileItem[]): Record<string, Attachment[]> {
  const out: Record<string, Attachment[]> = {};
  for (const f of files) if (f.milestoneId) (out[f.milestoneId] ??= []).push({ id: f.id, name: f.name, contentType: f.contentType, byteSize: f.byteSize, createdAt: f.createdAt, visibility: f.visibility, canEdit: f.canEdit });
  return out;
}
