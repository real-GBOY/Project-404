import { useMemo, useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { Select } from '../../components/Select';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { ErrorNote, Field, Loading, Panel, StatusPill, ago, copyText, del, patch, post, shortDate, useAct, useLoad, useToast } from '../kit';
import { useInternal } from '../context';
import { downloadFile, uploadFile } from '../../lib/api';
import {
  DELIVERABLE_STATE_LABEL,
  fileSize,
  type DeliverableDetail,
  type DeliverableSummary,
  type FileItem,
  type ProjectDetail,
  type ProjectSummary,
  type TaskSummary,
} from '../../lib/types';

/*
 * Files and deliverables, for every audience. The server returns only what the caller may see: AURIC staff the
 * files of their projects, a client only files shared with them and published deliverables. Downloads go through
 * the API with the session; there are no public links.
 */

const VIS_LABEL: Record<FileItem['visibility'], string> = { internal: 'Internal', client: 'Shared with client', deliverable: 'In a deliverable' };

// ── Files ───────────────────────────────────────────────────────────────────

export function FilesPage({ projectId, embedded = false, onChanged }: { projectId?: string; embedded?: boolean; onChanged?: () => void }) {
  const { ctx, can } = useInternal();
  const client = ctx.role === 'client';
  const [project, setProject] = useState(projectId ?? '');
  const projects = useLoad<ProjectSummary[]>(projectId ? null : '/workspace/projects');
  const files = useLoad<FileItem[]>(`/workspace/files${project ? `?projectId=${project}` : ''}`);
  const { data, error, loading } = files;
  // Changes here (upload, edit, share, delete) also refresh whatever else shows these files (e.g. milestones).
  const reload = () => {
    files.reload();
    onChanged?.();
  };
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<FileItem | null>(null);
  const { act, busy } = useAct();

  const list = loading && !data ? <Loading what="Loading files" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? (
    <Empty>{client ? 'Nothing has been shared with you yet.' : 'No files yet.'}</Empty>
  ) : (
    <ul className="flex flex-col">
      {data.map((f) => (
        <li key={f.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-3 last:border-0">
          <Icon name="clip" size={17} className="text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px]">{f.name}</span>
            <span className="block truncate text-[12px] text-muted">
              {!projectId && f.projectName && `${f.projectName} · `}{fileSize(f.byteSize)} · {client ? shortDate(f.createdAt) : `${f.uploadedByName} · ${ago(f.createdAt)}`}
              {f.description && ` · ${f.description}`}
            </span>
          </span>
          {!client && <span className={`font-mono text-[10.5px] uppercase tracking-[0.08em] ${f.visibility === 'internal' ? 'text-muted' : 'text-gold'}`}>{VIS_LABEL[f.visibility]}</span>}
          {can('share:project_file') && f.visibility !== 'deliverable' && (
            <button className="btn btn-ghost !min-h-[32px] !px-3 text-[12.5px]" disabled={busy} onClick={() => void act(() => patch(`/workspace/files/${f.id}`, { visibility: f.visibility === 'internal' ? 'client' : 'internal' }), f.visibility === 'internal' ? 'Shared with the client.' : 'Now internal only.', reload)}>
              {f.visibility === 'internal' ? 'Share with client' : 'Make internal'}
            </button>
          )}
          {f.canEdit && (
            <button className="btn btn-ghost !min-h-[32px] !px-3 text-[12.5px]" aria-label={`Edit ${f.name}`} onClick={() => setEditing(f)}>
              <Icon name="edit" size={14} /> Edit
            </button>
          )}
          <button className="btn btn-line !min-h-[32px] !px-3" aria-label={`Download ${f.name}`} onClick={() => void act(() => downloadFile(`/workspace/files/${f.id}/download`, f.name), 'Download started.')}><Icon name="download" size={15} /></button>
          {!client && f.visibility !== 'deliverable' && (
            <button
              className="grid h-[32px] w-[32px] place-items-center rounded-full text-muted hover:text-gold"
              aria-label={`Delete ${f.name}`}
              onClick={() => {
                if (window.confirm(`Delete "${f.name}"? This cannot be undone.`)) void act(() => del(`/workspace/files/${f.id}`), 'File deleted.', reload);
              }}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );

  const uploadBtn = can('upload:project_file') ? <button className={embedded ? 'btn btn-line !min-h-[34px]' : 'btn btn-gold'} onClick={() => setUploading(true)}><Icon name="plus" size={15} /> Upload</button> : null;

  if (embedded) {
    return (
      <Panel title="Files" aside={uploadBtn}>
        {list}
        {uploading && <UploadSheet projectId={projectId} onClose={() => setUploading(false)} onDone={reload} />}
        {editing && <EditFileSheet file={editing} onClose={() => setEditing(null)} onDone={reload} />}
      </Panel>
    );
  }
  return (
    <>
      <PageHead eyebrow={client ? 'Shared with you by AURIC' : 'Project files'} title="Files">
        <span className="flex gap-2">{ctx.role === 'admin' && <a className="btn btn-line" href="#/deliverables"><Icon name="deliverables" size={15} /> Deliverables</a>}{uploadBtn}</span>
      </PageHead>
      {!projectId && (projects.data?.length ?? 0) > 1 && (
        <div className="mb-5 w-full max-w-[320px]">
          <Select value={project} onChange={(e) => setProject(e.target.value)} placeholder="All projects" aria-label="Project">
            <option value="">All projects</option>
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
      )}
      <Panel>{list}</Panel>
      {uploading && <UploadSheet projectId={project || undefined} onClose={() => setUploading(false)} onDone={reload} />}
      {editing && <EditFileSheet file={editing} onClose={() => setEditing(null)} onDone={reload} />}
    </>
  );
}

/**
 * Edit a file: name, description, who sees it, and which milestone or task of its project it belongs to. The content,
 * project and uploader never change (upload a new file for new content); the server and database enforce that.
 */
function EditFileSheet({ file, onClose, onDone }: { file: FileItem; onClose: () => void; onDone: () => void }) {
  const { can } = useInternal();
  const { act, busy } = useAct();
  const projectFile = !!file.projectId && !file.requestId;
  const project = useLoad<ProjectDetail>(projectFile ? `/workspace/projects/${file.projectId}` : null);
  const tasks = useLoad<TaskSummary[]>(projectFile && can('read:task') ? `/workspace/tasks?projectId=${file.projectId}` : null);
  const canShare = projectFile && can('share:project_file') && file.visibility !== 'deliverable' && !!project.data?.canManage;
  const [f, setF] = useState({
    name: file.name,
    description: file.description ?? '',
    visibility: file.visibility,
    milestoneId: file.milestoneId ?? '',
    taskId: file.taskId ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const changes: Record<string, unknown> = {};
  if (f.name.trim() !== file.name) changes.name = f.name;
  if (f.description.trim() !== (file.description ?? '')) changes.description = f.description;
  if (canShare && f.visibility !== file.visibility) changes.visibility = f.visibility;
  if (projectFile && f.milestoneId !== (file.milestoneId ?? '')) changes.milestoneId = f.milestoneId || null;
  if (projectFile && f.taskId !== (file.taskId ?? '')) changes.taskId = f.taskId || null;
  return (
    <Sheet open onClose={onClose} label="Edit file">
      <SheetHead eyebrow="Files" title="Edit file" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(() => patch(`/workspace/files/${file.id}`, changes), 'File updated.', onDone);
          if (ok) onClose();
        }}
      >
        <Field label="Name" hint="If you leave out the extension, the original one is kept.">
          <input className="field" value={f.name} onChange={set('name')} required maxLength={200} />
        </Field>
        <Field label="Description (optional)">
          <textarea className="field min-h-[80px]" value={f.description} onChange={set('description')} maxLength={2000} />
        </Field>
        {canShare && (
          <Field label="Who sees it">
            <Select value={f.visibility} onChange={set('visibility')} aria-label="Visibility">
              <option value="internal">Internal: AURIC only</option>
              <option value="client">Shared with the client</option>
            </Select>
          </Field>
        )}
        {projectFile && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Milestone">
              <Select value={f.milestoneId} onChange={set('milestoneId')} placeholder="None" aria-label="Milestone">
                <option value="">None</option>
                {(project.data?.milestones ?? []).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </Select>
            </Field>
            {can('read:task') && (
              <Field label="Task">
                <Select value={f.taskId} onChange={set('taskId')} placeholder="None" aria-label="Task">
                  <option value="">None</option>
                  {(tasks.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </Select>
              </Field>
            )}
          </div>
        )}
        <p className="text-[12.5px] text-muted">
          {file.visibility === 'deliverable' ? 'This file is part of a deliverable, so the deliverable decides who sees it. ' : ''}
          {file.requestId ? 'Attached to a client request: always shared with that client. ' : ''}
          To change the content, upload a new file.
        </p>
        <button className="btn btn-gold self-start" disabled={busy || !f.name.trim() || !Object.keys(changes).length}>Save</button>
      </form>
    </Sheet>
  );
}

function UploadSheet({ projectId, onClose, onDone }: { projectId?: string; onClose: () => void; onDone: () => void }) {
  const { can } = useInternal();
  const projects = useLoad<ProjectSummary[]>(projectId ? null : '/workspace/projects');
  const [f, setF] = useState({ projectId: projectId ?? '', visibility: 'internal', description: '' });
  const [file, setFile] = useState<File | null>(null);
  const { act, busy } = useAct();
  return (
    <Sheet open onClose={onClose} label="Upload a file">
      <SheetHead eyebrow="Files" title="Upload a file" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!file) return;
          const ok = await act(() => uploadFile(`/workspace/projects/${f.projectId}/files`, file, { visibility: f.visibility, description: f.description }), 'File uploaded.', onDone);
          if (ok) onClose();
        }}
      >
        {!projectId && (
          <Field label="Project">
            <Select value={f.projectId} onChange={(e) => setF((p) => ({ ...p, projectId: e.target.value }))} placeholder="Choose a project" aria-label="Project" required>
              {(projects.data ?? []).filter((p) => p.status !== 'archived').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="File" hint="Up to 25 MB.">
          <input type="file" required className="text-[14px] text-muted file:mr-3 file:rounded-[4px] file:border file:border-[var(--line-strong)] file:bg-transparent file:px-3 file:py-2 file:text-cream" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Description (optional)"><input className="field" value={f.description} onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))} maxLength={2000} /></Field>
        {can('share:project_file') && (
          <Field label="Who sees it">
            <Select value={f.visibility} onChange={(e) => setF((p) => ({ ...p, visibility: e.target.value }))} aria-label="Visibility">
              <option value="internal">Internal: AURIC only</option>
              <option value="client">Shared with the client</option>
            </Select>
          </Field>
        )}
        <button className="btn btn-gold self-start" disabled={busy || !file || !f.projectId}>Upload</button>
      </form>
    </Sheet>
  );
}

// ── Deliverables ────────────────────────────────────────────────────────────

export function DeliverableList({ projectId, embedded = false }: { projectId?: string; embedded?: boolean }) {
  const { ctx, can } = useInternal();
  const client = ctx.role === 'client';
  const { data, error, loading, reload } = useLoad<DeliverableSummary[]>(`/workspace/deliverables${projectId ? `?projectId=${projectId}` : ''}`);
  const [creating, setCreating] = useState(false);

  const list = loading && !data ? <Loading what="Loading deliverables" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? (
    <Empty>{client ? 'No deliverables yet. They appear here when AURIC publishes them.' : 'No deliverables yet.'}</Empty>
  ) : (
    <ul className="flex flex-col">
      {data.map((d) => (
        <li key={d.id} className="border-b border-[var(--line)] last:border-0">
          <a href={`#/deliverables/${d.id}`} className="flex flex-wrap items-center gap-3 py-3.5 hover:text-gold">
            <Icon name="deliverables" size={18} className="text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{d.title}</span>
              <span className="block truncate text-[12.5px] text-muted">{!projectId && `${d.projectName} · `}{d.currentVersion ? `Version ${d.currentVersion}` : 'No version yet'}{d.publishedAt && ` · published ${shortDate(d.publishedAt)}`}</span>
            </span>
            <StatusPill value={d.state} text={client && d.state === 'awaiting_feedback' ? 'Needs your review' : DELIVERABLE_STATE_LABEL[d.state]} />
          </a>
        </li>
      ))}
    </ul>
  );

  const add = can('manage:deliverable') && projectId ? <button className="btn btn-line !min-h-[34px]" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> New deliverable</button> : null;
  if (embedded) {
    return (
      <Panel title="Deliverables" aside={add}>
        {list}
        {creating && projectId && <NewDeliverable projectId={projectId} onClose={() => setCreating(false)} />}
      </Panel>
    );
  }
  return (
    <>
      <PageHead eyebrow={client ? 'Work AURIC delivered to you' : 'Client deliverables'} title="Deliverables" />
      <Panel>{list}</Panel>
      {!client && can('manage:deliverable') && <p className="mt-3 text-[13px] text-muted">Create deliverables from a project page.</p>}
    </>
  );
}

function NewDeliverable({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { act, busy } = useAct();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  return (
    <Sheet open onClose={onClose} label="New deliverable">
      <SheetHead eyebrow="Deliverables" title="New deliverable" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          let id = '';
          const ok = await act(async () => {
            id = ((await post(`/workspace/projects/${projectId}/deliverables`, { title, description })) as { id: string }).id;
          }, 'Draft created. Add a version, then publish.');
          if (ok) window.location.hash = `#/deliverables/${id}`;
        }}
      >
        <Field label="Title"><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} autoFocus placeholder="e.g. Final logo files" /></Field>
        <Field label="Description (the client sees it)"><textarea className="field min-h-[90px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} /></Field>
        <button className="btn btn-gold self-start" disabled={busy || !title.trim()}>Create draft</button>
      </form>
    </Sheet>
  );
}

export function DeliverablePage({ id }: { id: string }) {
  const { ctx, can } = useInternal();
  const client = ctx.role === 'client';
  const { data: d, error, loading, reload } = useLoad<DeliverableDetail>(`/workspace/deliverables/${id}`);
  const { act, busy } = useAct();
  const [body, setBody] = useState('');
  const [adding, setAdding] = useState(false);
  const [links, setLinks] = useState(false);
  const current = useMemo(() => d?.versions.find((v) => v.versionNo === d.currentVersion) ?? null, [d]);

  if (loading && !d) return <Loading what="Loading deliverable" />;
  if (error || !d) return <ErrorNote message={error ?? 'Deliverable not found.'} retry={reload} />;

  const answer = (decision: 'comment' | 'approved' | 'changes_requested', ok: string) =>
    act(() => post(`/workspace/deliverables/${d.id}/feedback`, { decision, body }), ok, () => {
      setBody('');
      reload();
    });

  return (
    <>
      <a href="#/deliverables" className="lab mb-5 inline-flex items-center gap-2 hover:!text-gold"><Icon name="back" size={14} /> Deliverables</a>
      <PageHead eyebrow={d.projectName} title={<>{d.title}<span className="text-gold">.</span></>}>
        <StatusPill value={d.state} text={client && d.state === 'awaiting_feedback' ? 'Needs your review' : DELIVERABLE_STATE_LABEL[d.state]} />
      </PageHead>
      {d.description && <p className="copy -mt-4 mb-8 max-w-[70ch]">{d.description}</p>}

      <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" step={0.07}>
        <div className="flex flex-col gap-6">
          <RiseItem>
            <Panel title="Versions" aside={d.canManage ? <button className="btn btn-line !min-h-[34px]" onClick={() => setAdding(true)}><Icon name="plus" size={14} /> New version</button> : null}>
              {d.versions.length === 0 ? <p className="copy !text-[14px]">No version yet. Add one before publishing.</p> : (
                <ul className="flex flex-col">
                  {d.versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-3 last:border-0">
                      <span className={`font-display text-[15px] font-bold ${v.versionNo === d.currentVersion ? 'text-gold' : 'text-muted'}`}>v{v.versionNo}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px]">{v.fileName ?? v.linkUrl}</span>
                        <span className="block truncate text-[12px] text-muted">{v.note ? `${v.note} · ` : ''}{shortDate(v.createdAt)}{v.byteSize ? ` · ${fileSize(v.byteSize)}` : ''}</span>
                      </span>
                      {v.fileId ? (
                        <button className="btn btn-line !min-h-[32px] !px-3" aria-label={`Download version ${v.versionNo}`} onClick={() => void act(() => downloadFile(`/workspace/files/${v.fileId}/download`, v.fileName ?? 'deliverable'), 'Download started.')}><Icon name="download" size={15} /></button>
                      ) : (
                        <a className="btn btn-line !min-h-[32px] !px-3" href={v.linkUrl} target="_blank" rel="noreferrer noopener" aria-label={`Open version ${v.versionNo}`}><Icon name="link" size={15} /></a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </RiseItem>
          <RiseItem>
            <Panel title="Feedback">
              {d.feedback.length === 0 ? <p className="copy !text-[14px]">{d.publishedAt ? 'No feedback yet.' : 'The client can answer once this is published.'}</p> : (
                <ol className="flex flex-col gap-4">
                  {d.feedback.map((f) => (
                    <li key={f.id} className="border-b border-[var(--line)] pb-3 last:border-0">
                      <div className="flex flex-wrap items-baseline gap-2 text-[13px]">
                        <span className="font-medium">{f.authorName}</span>
                        <span className={`font-mono text-[10.5px] uppercase tracking-[0.08em] ${f.decision === 'changes_requested' ? 'text-[#f08a6c]' : f.decision === 'approved' ? 'text-ok' : 'text-muted'}`}>{f.decision === 'comment' ? 'Comment' : f.decision === 'approved' ? 'Approved' : 'Asked for changes'} · v{f.versionNo}</span>
                        <span className="text-muted">{ago(f.createdAt)}</span>
                      </div>
                      {f.body && <p className="mt-1 whitespace-pre-wrap text-[14.5px] text-copy">{f.body}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </RiseItem>
        </div>
        <div className="flex flex-col gap-6">
          {client && can('feedback:deliverable') && current && (
            <RiseItem>
              <Panel title={`Your answer on v${d.currentVersion}`}>
                <textarea className="field mb-3 min-h-[100px]" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} placeholder="Your comments (required to ask for changes)" aria-label="Feedback" />
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-gold" disabled={busy} onClick={() => void answer('approved', 'Approved. Thank you!')}><Icon name="check" size={15} /> Approve</button>
                  <button className="btn btn-line" disabled={busy || !body.trim()} onClick={() => void answer('changes_requested', 'Sent to AURIC.')}>Ask for changes</button>
                  <button className="btn btn-ghost" disabled={busy || !body.trim()} onClick={() => void answer('comment', 'Comment sent.')}>Comment</button>
                </div>
              </Panel>
            </RiseItem>
          )}
          {!client && (
            <RiseItem>
              <Panel title="Publishing">
                {d.publishedAt ? (
                  <>
                    <p className="copy !text-[14px]">Published {shortDate(d.publishedAt)}{d.publishedByName && ` by ${d.publishedByName}`}. The client sees it and can answer. New versions reach them as they are added.</p>
                    {d.canManage && can('publish:deliverable') && (
                      <button className="btn btn-line mt-4" onClick={() => setLinks(true)}><Icon name="link" size={15} /> Approval links</button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="copy mb-4 !text-[14px]">A draft: only AURIC sees it. Publishing shows it to the client and notifies them.</p>
                    {d.canManage && can('publish:deliverable') && (
                      <button
                        className="btn btn-gold"
                        disabled={busy || d.currentVersion === 0}
                        onClick={() => {
                          if (window.confirm('Publish this deliverable to the client? They will be notified.')) void act(() => post(`/workspace/deliverables/${d.id}/publish`), 'Published to the client.', reload);
                        }}
                      >
                        Publish to client
                      </button>
                    )}
                  </>
                )}
              </Panel>
            </RiseItem>
          )}
        </div>
      </Stagger>
      {adding && <NewVersion d={d} onClose={() => setAdding(false)} onDone={reload} />}
      {links && <ApprovalLinksSheet deliverableId={d.id} title={d.title} onClose={() => setLinks(false)} />}
    </>
  );
}

function NewVersion({ d, onClose, onDone }: { d: DeliverableDetail; onClose: () => void; onDone: () => void }) {
  const files = useLoad<FileItem[]>(`/workspace/files?projectId=${d.projectId}`);
  const { act, busy } = useAct();
  const [mode, setMode] = useState<'upload' | 'existing' | 'link'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [fileId, setFileId] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [note, setNote] = useState('');
  return (
    <Sheet open onClose={onClose} label="New version">
      <SheetHead eyebrow={d.title} title={`Version ${d.currentVersion + 1}`} onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(async () => {
            let id = fileId;
            if (mode === 'upload' && file) id = ((await uploadFile(`/workspace/projects/${d.projectId}/files`, file, { description: `Deliverable: ${d.title}` })) as { id: string }).id;
            await post(`/workspace/deliverables/${d.id}/versions`, mode === 'link' ? { linkUrl, note } : { fileId: id, note });
          }, 'Version added.', onDone);
          if (ok) onClose();
        }}
      >
        <div className="flex gap-2" role="group" aria-label="Version source">
          {(['upload', 'existing', 'link'] as const).map((m) => <button type="button" key={m} className="chip" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'upload' ? 'Upload a file' : m === 'existing' ? 'Project file' : 'Link'}</button>)}
        </div>
        {mode === 'upload' && <input type="file" required className="text-[14px] text-muted file:mr-3 file:rounded-[4px] file:border file:border-[var(--line-strong)] file:bg-transparent file:px-3 file:py-2 file:text-cream" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="File" />}
        {mode === 'existing' && (
          <Select value={fileId} onChange={(e) => setFileId(e.target.value)} placeholder="Choose a project file" aria-label="Project file">
            {(files.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        )}
        {mode === 'link' && <input className="field" type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://" required aria-label="Link" />}
        <Field label="Note (the client sees it)"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="What changed" /></Field>
        <button className="btn btn-gold self-start" disabled={busy || (mode === 'upload' && !file) || (mode === 'existing' && !fileId) || (mode === 'link' && !linkUrl)}>Add version</button>
      </form>
    </Sheet>
  );
}

/**
 * Approval links: each person at the client gets their own link to approve the current version or ask for changes
 * without signing in. Making fresh links here replaces their earlier ones (only the newest works). When email is set
 * up they were already emailed on publishing; otherwise copy a link and send it yourself.
 */
function ApprovalLinksSheet({ deliverableId, title, onClose }: { deliverableId: string; title: string; onClose: () => void }) {
  const toast = useToast();
  const { act, busy } = useAct();
  const [result, setResult] = useState<{ emailed: boolean; links: { userId: string; name: string; email: string; link: string; expiresAt: string }[] } | null>(null);
  return (
    <Sheet open onClose={onClose} label="Approval links">
      <SheetHead eyebrow={title} title="Approval links" onClose={onClose} />
      <div className="flex flex-col gap-5 p-6">
        <p className="copy !text-[14px]">Each person at the client gets their own link to approve this version or ask for changes, without signing in. A link works once and expires in 14 days. Making new links replaces their earlier ones.</p>
        {!result ? (
          <button
            className="btn btn-gold self-start"
            disabled={busy}
            onClick={() => void act(async () => { setResult((await post(`/workspace/deliverables/${deliverableId}/approval-links`)) as typeof result); }, 'Fresh links ready.')}
          >
            Make fresh links
          </button>
        ) : !result.links.length ? (
          <p className="copy !text-[14px]">Nobody at this company has an active account yet. Invite them first.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {result.links.map((l) => (
              <li key={l.userId} className="flex flex-col gap-2 rounded-[8px] border border-[var(--line)] p-3">
                <span className="text-[14px]">{l.name} <span className="text-[12.5px] text-muted">· {l.email}</span></span>
                <span className="flex gap-2">
                  <input className="field !min-h-[36px] font-mono !text-[12px]" readOnly value={l.link} onFocus={(e) => e.target.select()} aria-label={`Approval link for ${l.name}`} />
                  <button className="btn btn-gold !min-h-[36px] shrink-0" onClick={async () => toast((await copyText(l.link)) ? 'Link copied.' : 'Select the link and copy it.')}>Copy</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
