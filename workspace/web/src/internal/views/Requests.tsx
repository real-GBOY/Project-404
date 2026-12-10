import { useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { Select } from '../../components/Select';
import { DatePicker } from '../../components/DatePicker';
import { ErrorNote, Field, Loading, Panel, StatusPill, ago, post, useAct, useLoad } from '../kit';
import { uploadFile } from '../../lib/api';
import { Attachments } from '../../components/Attachments';
import { useInternal } from '../context';
import { REQUEST_KIND_LABEL, REQUEST_STATUS_LABEL, type Person, type ProjectDetail, type ProjectSummary, type RequestItem, type RequestKind } from '../../lib/types';

/*
 * Client requests. A client submits a request (a new service, something on a project, a revision) and follows it.
 * AURIC (the project's manager, or an admin; an admin for new services) reviews it: under review, approved,
 * declined, or converted into a task. Nothing turns into a task by itself.
 */
export function RequestsPage({ focus }: { focus?: string }) {
  const { ctx, can } = useInternal();
  const client = ctx.role === 'client';
  const { data, error, loading, reload } = useLoad<RequestItem[]>('/workspace/requests');
  const [creating, setCreating] = useState(false);
  const open = (data ?? []).filter((r) => r.status === 'submitted' || r.status === 'under_review');
  const closed = (data ?? []).filter((r) => !(r.status === 'submitted' || r.status === 'under_review'));

  return (
    <>
      <PageHead eyebrow={client ? 'Ask AURIC for something' : `${open.length} waiting for review`} title="Requests">
        {can('create:request') && <button className="btn btn-gold" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> New request</button>}
      </PageHead>
      {loading && !data ? <Loading what="Loading requests" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? (
        <Empty>{client ? 'No requests yet. Ask for a new service, a change on a project, or a revision.' : 'No client requests.'}</Empty>
      ) : (
        <div className="flex flex-col gap-6">
          {open.length > 0 && <Panel title="Open">{open.map((r) => <RequestRow key={r.id} r={r} client={client} canReview={can('review:request')} onDone={reload} expanded={focus === r.id} />)}</Panel>}
          {closed.length > 0 && <Panel title="Closed">{closed.map((r) => <RequestRow key={r.id} r={r} client={client} canReview={false} onDone={reload} expanded={focus === r.id} />)}</Panel>}
        </div>
      )}
      {creating && <NewRequest onClose={() => setCreating(false)} onDone={reload} />}
    </>
  );
}

function RequestRow({ r, client, canReview, onDone, expanded }: { r: RequestItem; client: boolean; canReview: boolean; onDone: () => void; expanded: boolean }) {
  const [open, setOpen] = useState(expanded);
  const [note, setNote] = useState('');
  const [converting, setConverting] = useState(false);
  const { act, busy } = useAct();
  const review = (status: 'under_review' | 'approved' | 'rejected', ok: string) =>
    act(() => post(`/workspace/requests/${r.id}/review`, { status, ...(note ? { note } : {}) }), ok, () => {
      setNote('');
      onDone();
    });
  return (
    <div className="border-b border-[var(--line)] py-3.5 last:border-0">
      <button className="flex w-full flex-wrap items-center gap-3 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{r.title}</span>
          <span className="block truncate text-[12.5px] text-muted">{REQUEST_KIND_LABEL[r.kind]}{r.projectName && ` · ${r.projectName}`}{!client && ` · ${r.createdByName}`} · {ago(r.createdAt)}</span>
        </span>
        <StatusPill value={r.status} text={REQUEST_STATUS_LABEL[r.status]} />
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3 pl-1">
          {r.body && <p className="whitespace-pre-wrap text-[14.5px] leading-[1.6] text-copy">{r.body}</p>}
          {r.reviewNote && <p className="rounded-[6px] border border-[var(--line)] bg-ink p-3 text-[14px]"><span className="lab mr-2 !text-gold">AURIC</span>{r.reviewNote}</p>}
          <Attachments
            files={r.files ?? []}
            canAdd={(client || canReview) && (r.status === 'submitted' || r.status === 'under_review')}
            onAdd={(file) => void act(() => uploadFile(`/workspace/requests/${r.id}/files`, file), 'File attached.', onDone)}
            busy={busy}
          />
          {r.taskId && !client && <a className="text-[13.5px] text-gold" href={`#/tasks/${r.taskId}`}>Open the task →</a>}
          {canReview && (
            <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3">
              <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the client (optional)" maxLength={2000} aria-label="Note to the client" />
              <div className="flex flex-wrap gap-2">
                {r.status === 'submitted' && <button className="btn btn-line !min-h-[34px]" disabled={busy} onClick={() => void review('under_review', 'Marked under review.')}>Under review</button>}
                <button className="btn btn-gold !min-h-[34px]" disabled={busy} onClick={() => void review('approved', 'Request approved.')}>Approve</button>
                {r.projectId && <button className="btn btn-line !min-h-[34px]" disabled={busy} onClick={() => setConverting(true)}>Convert to task</button>}
                <button className="btn btn-ghost !min-h-[34px]" disabled={busy} onClick={() => { if (window.confirm('Decline this request?')) void review('rejected', 'Request declined.'); }}>Decline</button>
              </div>
            </div>
          )}
        </div>
      )}
      {converting && <ConvertSheet r={r} onClose={() => setConverting(false)} onDone={onDone} />}
    </div>
  );
}

function ConvertSheet({ r, onClose, onDone }: { r: RequestItem; onClose: () => void; onDone: () => void }) {
  // Same as a new task: any active AURIC staff member; someone not on the project joins its team (and is told so).
  const project = useLoad<ProjectDetail>(`/workspace/projects/${r.projectId}`);
  const staff = useLoad<Pick<Person, 'userId' | 'name' | 'role' | 'status'>[]>('/workspace/team');
  const onTeam = new Set((project.data?.team ?? []).map((t) => t.userId));
  const people = (staff.data ?? []).filter((p) => p.status !== 'disabled' && p.role !== 'client_user');
  const { act, busy } = useAct();
  const [title, setTitle] = useState(r.title);
  const [assigneeId, setAssigneeId] = useState('');
  const [dueOn, setDueOn] = useState('');
  return (
    <Sheet open onClose={onClose} label="Convert to task">
      <SheetHead eyebrow={r.projectName ?? 'Request'} title="Convert to task" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(() => post(`/workspace/requests/${r.id}/convert`, { title, assigneeId: assigneeId || null, dueOn: dueOn || null }), 'Task created from the request.', onDone);
          if (ok) onClose();
        }}
      >
        <Field label="Task title"><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Assign to">
            <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} placeholder="Unassigned" aria-label="Assignee">
              <option value="">Unassigned</option>
              {people.map((p) => <option key={p.userId} value={p.userId}>{p.name}{project.data && !onTeam.has(p.userId) ? ' · joins the project' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Deadline"><DatePicker value={dueOn} onChange={(e) => setDueOn(e.target.value)} aria-label="Deadline" /></Field>
        </div>
        <p className="text-[13px] text-muted">The request's text becomes the task's instructions. The client sees the request as "converted"; the task itself stays internal.</p>
        <button className="btn btn-gold self-start" disabled={busy || !title.trim()}>Create task</button>
      </form>
    </Sheet>
  );
}

function NewRequest({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const projects = useLoad<ProjectSummary[]>('/workspace/projects');
  const { act, busy } = useAct();
  const [f, setF] = useState({ kind: 'project' as RequestKind, projectId: '', title: '', body: '' });
  const [files, setFiles] = useState<File[]>([]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const needsProject = f.kind !== 'new_service';
  return (
    <Sheet open onClose={onClose} label="New request">
      <SheetHead eyebrow="Requests" title="New request" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(async () => {
            const created = (await post('/workspace/requests', { kind: f.kind, title: f.title, body: f.body, ...(f.projectId ? { projectId: f.projectId } : {}) })) as { id: string };
            for (const file of files) await uploadFile(`/workspace/requests/${created.id}/files`, file);
            return created;
          }, files.length ? `Request sent with ${files.length} file${files.length > 1 ? 's' : ''}.` : 'Request sent to AURIC.', onDone);
          if (ok) onClose();
        }}
      >
        <Field label="What is it about">
          <Select value={f.kind} onChange={set('kind')} aria-label="Request type">
            <option value="project">Something on a project</option>
            <option value="revision">A revision</option>
            <option value="new_service">A new service</option>
          </Select>
        </Field>
        {needsProject && (
          <Field label="Project">
            <Select value={f.projectId} onChange={set('projectId')} placeholder="Choose a project" aria-label="Project" required>
              {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Title"><input className="field" value={f.title} onChange={set('title')} required maxLength={200} /></Field>
        <Field label="Details"><textarea className="field min-h-[130px]" value={f.body} onChange={set('body')} maxLength={10000} placeholder="What you need, by when, anything helpful" /></Field>
        <Field label="Attach files (optional)" hint="Briefs, references, screenshots. Up to 25 MB each.">
          <input type="file" multiple className="field !py-2" aria-label="Attach files" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </Field>
        {files.length > 0 && <ul className="-mt-2 flex flex-col gap-1 text-[13px] text-muted">{files.map((x) => <li key={x.name}>{x.name}</li>)}</ul>}
        <button className="btn btn-gold self-start" disabled={busy || !f.title.trim() || (needsProject && !f.projectId)}>Send request</button>
        <p className="text-[12.5px] text-muted">AURIC reviews every request and answers here.</p>
      </form>
    </Sheet>
  );
}

