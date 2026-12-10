import { useMemo, useState } from 'react';
import { Avatar, Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { Select } from '../../components/Select';
import { DatePicker } from '../../components/DatePicker';
import { TaskTimePanel } from './Time';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { ErrorNote, Field, Loading, Panel, StatusPill, ago, del, overdue, patch, post, shortDate, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { downloadFile, uploadFile } from '../../lib/api';
import { PRIORITY_LABEL, TASK_STATUS_LABEL, fileSize, type Person, type ProjectDetail, type ProjectSummary, type TaskDetail, type TaskPriority, type TaskStatus, type TaskSummary } from '../../lib/types';

/*
 * Tasks. Admins see every task, project managers the tasks on their projects, team members their own (the server
 * decides; this screen only shows what comes back). The flow: to do -> in progress -> submitted for review ->
 * approved (completed) or revision needed -> back in progress.
 */

const FILTERS: [TaskStatus | 'open' | 'all', string][] = [
  ['open', 'Open'],
  ['in_review', 'In review'],
  ['revision_needed', 'Revision needed'],
  ['completed', 'Completed'],
  ['all', 'All'],
];
const isOpen = (s: TaskStatus) => s !== 'completed';

export function TaskList({ projectId, embedded = false }: { projectId?: string; embedded?: boolean }) {
  const { ctx, can } = useInternal();
  const mineOnly = ctx.role === 'team';
  const { data, error, loading, reload } = useLoad<TaskSummary[]>(`/workspace/tasks${projectId ? `?projectId=${projectId}` : ''}`);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('open');
  const [creating, setCreating] = useState(false);
  const shown = useMemo(
    () => (data ?? []).filter((t) => (filter === 'all' ? true : filter === 'open' ? isOpen(t.status) : t.status === filter)),
    [data, filter],
  );

  const list = loading && !data ? <Loading what="Loading tasks" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !shown.length ? (
    <Empty>{data?.length ? 'Nothing here with this filter.' : mineOnly ? 'No tasks assigned to you yet.' : 'No tasks yet.'}</Empty>
  ) : (
    <ul className="flex flex-col">
      {shown.map((t) => <TaskRow key={t.id} t={t} showProject={!projectId} />)}
    </ul>
  );

  if (embedded) {
    return (
      <Panel title="Tasks" aside={can('create:task') && projectId ? <button className="btn btn-line !min-h-[34px]" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> New task</button> : null}>
        {list}
        {creating && projectId && <NewTask projectId={projectId} onClose={() => setCreating(false)} onDone={reload} />}
      </Panel>
    );
  }

  return (
    <>
      <PageHead eyebrow={mineOnly ? 'Assigned to you' : ctx.role === 'manager' ? 'On your projects' : 'Across every project'} title={mineOnly ? 'My tasks' : 'Tasks'}>
        <span className="flex gap-2">
          {can('review:request') && <a className="btn btn-line" href="#/requests"><Icon name="requests" size={15} /> Client requests</a>}
          {can('create:task') && <button className="btn btn-gold" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> New task</button>}
        </span>
      </PageHead>
      {data && data.length > 0 && (
        <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto" role="group" aria-label="Filter tasks">
          {FILTERS.map(([v, l]) => {
            const n = (data ?? []).filter((t) => (v === 'all' ? true : v === 'open' ? isOpen(t.status) : t.status === v)).length;
            return <button key={v} className="chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l} · {n}</button>;
          })}
        </div>
      )}
      <Panel>{list}</Panel>
      {creating && <NewTask onClose={() => setCreating(false)} onDone={reload} />}
    </>
  );
}

function TaskRow({ t, showProject }: { t: TaskSummary; showProject: boolean }) {
  const late = isOpen(t.status) && overdue(t.dueOn);
  return (
    <li className="border-b border-[var(--line)] last:border-0">
      <a href={`#/tasks/${t.id}`} className="flex flex-wrap items-center gap-3 py-3.5 transition-colors hover:text-gold">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{t.title}</span>
          <span className="block truncate text-[12.5px] text-muted">
            {showProject && `${t.projectName} · `}{t.assigneeName ?? 'Unassigned'}{t.dueOn && <> · <span className={late ? 'text-[#f08a6c]' : ''}>due {shortDate(t.dueOn)}{late && ' (late)'}</span></>}
          </span>
        </span>
        {(t.priority === 'high' || t.priority === 'urgent') && <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-gold">{PRIORITY_LABEL[t.priority]}</span>}
        <StatusPill value={t.status} text={TASK_STATUS_LABEL[t.status]} />
      </a>
    </li>
  );
}

function NewTask({ projectId, onClose, onDone }: { projectId?: string; onClose: () => void; onDone: () => void }) {
  const projects = useLoad<ProjectSummary[]>(projectId ? null : '/workspace/projects');
  const [f, setF] = useState({ projectId: projectId ?? '', title: '', description: '', assigneeId: '', priority: 'normal' as TaskPriority, dueOn: '' });
  const team = useLoad<Pick<Person, 'userId' | 'name' | 'role' | 'status'>[]>('/workspace/team');
  const { act, busy } = useAct();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const people = (team.data ?? []).filter((p) => p.status !== 'disabled' && p.role !== 'client_user');
  // Assigning someone who is not on the project adds them to its team: say so in the list.
  const project = useLoad<ProjectDetail>(f.projectId ? `/workspace/projects/${f.projectId}` : null);
  const onTeam = new Set((project.data?.team ?? []).map((t) => t.userId));
  const open = (projects.data ?? []).filter((p) => p.status !== 'archived' && p.status !== 'completed');

  return (
    <Sheet open onClose={onClose} label="New task">
      <SheetHead eyebrow="Tasks" title="New task" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(
            () => post(`/workspace/projects/${f.projectId}/tasks`, { title: f.title, description: f.description, assigneeId: f.assigneeId || null, priority: f.priority, dueOn: f.dueOn || null }),
            f.assigneeId ? 'Task created and assigned.' : 'Task created.',
            onDone,
          );
          if (ok) onClose();
        }}
      >
        {!projectId && (
          <Field label="Project">
            <Select value={f.projectId} onChange={set('projectId')} placeholder="Choose a project" aria-label="Project" required>
              {open.map((p) => <option key={p.id} value={p.id}>{p.name}{p.companyName ? ` · ${p.companyName}` : ''}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Title"><input className="field" value={f.title} onChange={set('title')} required maxLength={200} autoFocus /></Field>
        <Field label="Instructions" hint="What to do and what done looks like.">
          <textarea className="field min-h-[110px]" value={f.description} onChange={set('description')} maxLength={10000} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Assign to">
            <Select value={f.assigneeId} onChange={set('assigneeId')} placeholder="Unassigned" aria-label="Assignee">
              <option value="">Unassigned</option>
              {people.map((p) => <option key={p.userId} value={p.userId}>{p.name}{project.data && !onTeam.has(p.userId) ? ' · joins the project' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={f.priority} onChange={set('priority')} aria-label="Priority">
              {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}
            </Select>
          </Field>
          <Field label="Deadline"><DatePicker value={f.dueOn} onChange={set('dueOn')} aria-label="Deadline" /></Field>
        </div>
        {team.error && <p className="text-[13px] text-muted">The team list could not load; you can assign the task later.</p>}
        <button className="btn btn-gold self-start" disabled={busy || !f.projectId || !f.title.trim()}>Create task</button>
      </form>
    </Sheet>
  );
}

// ── Detail ──────────────────────────────────────────────────────────────────

const KIND_LABEL: Record<string, string> = { comment: 'Comment', submission: 'Submitted for review', approval: 'Approved', revision_request: 'Revision requested' };

export function TaskPage({ id }: { id: string }) {
  const { can } = useInternal();
  const { data: t, error, loading, reload } = useLoad<TaskDetail>(`/workspace/tasks/${id}`);
  const { act, busy } = useAct();
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [editing, setEditing] = useState(false);

  if (loading && !t) return <Loading what="Loading task" />;
  if (error || !t) return <ErrorNote message={error ?? 'Task not found.'} retry={reload} />;

  const move = (status: TaskStatus, ok: string) => act(() => post(`/workspace/tasks/${t.id}/status`, { status }), ok, reload);
  const canSubmit = t.isAssignee && ['todo', 'in_progress', 'revision_needed'].includes(t.status);

  return (
    <>
      <a href="#/tasks" className="lab mb-5 inline-flex items-center gap-2 hover:!text-gold"><Icon name="back" size={14} /> Tasks</a>
      <PageHead eyebrow={t.projectName} title={<>{t.title}<span className="text-gold">.</span></>}>
        <StatusPill value={t.status} text={TASK_STATUS_LABEL[t.status]} />
      </PageHead>

      <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" step={0.07}>
        <div className="flex flex-col gap-6">
          <RiseItem>
            <Panel title="Instructions" aside={t.canReview ? <button className="btn btn-ghost !min-h-[32px] !px-3 text-[12.5px]" onClick={() => setEditing(true)}><Icon name="edit" size={14} /> Edit</button> : null}>
              {t.description ? <p className="whitespace-pre-wrap text-[15px] leading-[1.65] text-copy">{t.description}</p> : <p className="copy !text-[14px]">No instructions written.</p>}
              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--line)] pt-4 sm:grid-cols-4">
                {[
                  ['Assigned to', t.assigneeName ?? 'Unassigned'],
                  ['Priority', PRIORITY_LABEL[t.priority]],
                  ['Deadline', t.dueOn ? shortDate(t.dueOn) : '—'],
                  ['Created by', t.createdByName],
                ].map(([k, v]) => (
                  <div key={k}><dt className="lab !text-[10px]">{k}</dt><dd className={`mt-1 text-[14px] ${k === 'Deadline' && isOpen(t.status) && overdue(t.dueOn) ? 'text-[#f08a6c]' : ''}`}>{v}</dd></div>
                ))}
              </dl>
            </Panel>
          </RiseItem>

          <RiseItem>
            <Panel title="Activity">
              {t.comments.length === 0 ? <p className="copy !text-[14px]">Nothing yet.</p> : (
                <ol className="flex flex-col gap-4">
                  {t.comments.map((c) => (
                    <li key={c.id} className="flex gap-3">
                      <Avatar name={c.authorName} size={30} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-2 text-[13px]">
                          <span className="font-medium">{c.authorName}</span>
                          {c.kind !== 'comment' && <span className={`font-mono text-[10.5px] uppercase tracking-[0.08em] ${c.kind === 'revision_request' ? 'text-[#f08a6c]' : 'text-gold'}`}>{KIND_LABEL[c.kind]}</span>}
                          <span className="text-muted">{ago(c.createdAt)}</span>
                        </div>
                        {c.body && <p className="mt-1 whitespace-pre-wrap text-[14.5px] leading-[1.6] text-copy">{c.body}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              <form
                className="mt-5 flex gap-2 border-t border-[var(--line)] pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(() => post(`/workspace/tasks/${t.id}/comments`, { body: comment }), 'Comment added.', () => {
                    setComment('');
                    reload();
                  });
                }}
              >
                <input className="field" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment" maxLength={5000} aria-label="Comment" />
                <button className="btn btn-line" disabled={busy || !comment.trim()} aria-label="Send comment"><Icon name="send" size={15} /></button>
              </form>
            </Panel>
          </RiseItem>
        </div>

        <div className="flex flex-col gap-6">
          {(t.isAssignee || t.canReview) && t.status !== 'completed' && (
            <RiseItem>
              <Panel title="Next step">
                {t.isAssignee && (t.status === 'todo' || t.status === 'revision_needed') && (
                  <button className="btn btn-gold mb-4" disabled={busy} onClick={() => void move('in_progress', 'Task started.')}><Icon name="play" size={15} /> {t.status === 'todo' ? 'Start working' : 'Start the revision'}</button>
                )}
                {canSubmit && (
                  <form
                    className="flex flex-col gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(() => post(`/workspace/tasks/${t.id}/submit`, { note }), 'Submitted for review.', () => {
                        setNote('');
                        reload();
                      });
                    }}
                  >
                    <Field label="Submit for review" hint="Attach your work under Files below first, then add a note for the reviewer.">
                      <textarea className="field min-h-[90px]" value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} placeholder="What you did, anything to check" />
                    </Field>
                    <button className="btn btn-line self-start" disabled={busy}><Icon name="check" size={15} /> Submit for review</button>
                  </form>
                )}
                {t.canReview && t.status === 'in_review' && (
                  <div className="flex flex-col gap-3">
                    <p className="copy !text-[14px]">{t.assigneeName ?? 'The assignee'} submitted this for review.</p>
                    <textarea className="field min-h-[80px]" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} maxLength={5000} placeholder="Feedback (required to ask for a revision)" aria-label="Review note" />
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-gold" disabled={busy} onClick={() => void act(() => post(`/workspace/tasks/${t.id}/review`, { decision: 'approve', note: reviewNote }), 'Task approved.', () => { setReviewNote(''); reload(); })}><Icon name="check" size={15} /> Approve</button>
                      <button className="btn btn-line" disabled={busy || !reviewNote.trim()} onClick={() => void act(() => post(`/workspace/tasks/${t.id}/review`, { decision: 'revise', note: reviewNote }), 'Revision requested.', () => { setReviewNote(''); reload(); })}>Request revision</button>
                    </div>
                  </div>
                )}
                {t.canReview && t.status !== 'in_review' && !t.isAssignee && <p className="copy !text-[14px]">Waiting on {t.assigneeName ?? 'an assignee'}.</p>}
                {t.isAssignee && !t.canReview && t.status === 'in_review' && <p className="copy !text-[14px]">Submitted. Waiting for your project manager to review it; you will get a notification.</p>}
              </Panel>
            </RiseItem>
          )}
          <RiseItem>
            <TaskFiles task={t} onChange={reload} />
            {can('track:time') && <TaskTimePanel taskId={t.id} projectId={t.projectId} />}
          </RiseItem>
          {t.canReview && (
            <RiseItem>
              <Panel title="Manage">
                <div className="flex flex-wrap gap-2">
                  {t.status === 'completed' && <button className="btn btn-line" disabled={busy} onClick={() => void move('in_progress', 'Task reopened.')}>Reopen</button>}
                  <button
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm('Delete this task and its comments? This cannot be undone.')) void act(() => del(`/workspace/tasks/${t.id}`), 'Task deleted.', () => { window.location.hash = '#/tasks'; });
                    }}
                  >
                    Delete task
                  </button>
                </div>
              </Panel>
            </RiseItem>
          )}
        </div>
      </Stagger>
      {editing && <EditTask t={t} onClose={() => setEditing(false)} onSaved={reload} />}
    </>
  );
}

function TaskFiles({ task, onChange }: { task: TaskDetail; onChange: () => void }) {
  const { act, busy } = useAct();
  const { can } = useInternal();
  const [file, setFile] = useState<File | null>(null);
  return (
    <Panel title="Files" aside={<span className="lab">{task.files.length}</span>}>
      {task.files.length === 0 ? <p className="copy mb-3 !text-[14px]">No files attached.</p> : (
        <ul className="mb-3 flex flex-col">
          {task.files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 border-b border-[var(--line)] py-2.5 last:border-0">
              <Icon name="clip" size={16} className="text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px]">{f.name}</span>
                <span className="block text-[12px] text-muted">{fileSize(f.byteSize)} · {f.uploadedByName} · {ago(f.createdAt)}</span>
              </span>
              <button className="btn btn-ghost !min-h-[32px] !px-2" aria-label={`Download ${f.name}`} onClick={() => void act(() => downloadFile(`/workspace/files/${f.id}/download`, f.name), 'Download started.')}><Icon name="download" size={15} /></button>
            </li>
          ))}
        </ul>
      )}
      {can('upload:project_file') && (task.isAssignee || task.canReview) && (
        <form
          className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!file) return;
            void act(() => uploadFile(`/workspace/projects/${task.projectId}/files`, file, { taskId: task.id }), 'File attached.', () => {
              setFile(null);
              (e.target as HTMLFormElement).reset();
              onChange();
            });
          }}
        >
          <input type="file" className="min-w-0 flex-1 text-[13px] text-muted file:mr-3 file:rounded-[4px] file:border file:border-[var(--line-strong)] file:bg-transparent file:px-3 file:py-1.5 file:text-cream" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="File to attach" />
          <button className="btn btn-line !min-h-[36px]" disabled={busy || !file}>Upload</button>
        </form>
      )}
      <p className="mt-2 text-[12px] text-muted">Task files are internal. Only AURIC sees them.</p>
    </Panel>
  );
}

function EditTask({ t, onClose, onSaved }: { t: TaskDetail; onClose: () => void; onSaved: () => void }) {
  const team = useLoad<Pick<Person, 'userId' | 'name' | 'role' | 'status'>[]>('/workspace/team');
  const { act, busy } = useAct();
  const [f, setF] = useState({ title: t.title, description: t.description, assigneeId: t.assigneeId ?? '', priority: t.priority, dueOn: t.dueOn?.slice(0, 10) ?? '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Sheet open onClose={onClose} label="Edit task">
      <SheetHead eyebrow={t.projectName} title="Edit task" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(() => patch(`/workspace/tasks/${t.id}`, { ...f, assigneeId: f.assigneeId || null, dueOn: f.dueOn || null }), 'Task saved.', onSaved);
          if (ok) onClose();
        }}
      >
        <Field label="Title"><input className="field" value={f.title} onChange={set('title')} required maxLength={200} /></Field>
        <Field label="Instructions"><textarea className="field min-h-[120px]" value={f.description} onChange={set('description')} maxLength={10000} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Assign to">
            <Select value={f.assigneeId} onChange={set('assigneeId')} placeholder="Unassigned" aria-label="Assignee">
              <option value="">Unassigned</option>
              {(team.data ?? []).filter((p) => p.status !== 'disabled').map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={f.priority} onChange={set('priority')} aria-label="Priority">{(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}</Select>
          </Field>
          <Field label="Deadline"><DatePicker value={f.dueOn} onChange={set('dueOn')} aria-label="Deadline" /></Field>
        </div>
        <button className="btn btn-gold self-start" disabled={busy || !f.title.trim()}>Save</button>
      </form>
    </Sheet>
  );
}
