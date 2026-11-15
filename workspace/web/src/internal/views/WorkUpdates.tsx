import { useState } from 'react';
import { Empty, PageHead } from '../../components/ui';
import { ErrorNote, Field, Loading, patch, post, shortDate, StatusPill, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { Select } from '../../components/Select';

type Upd = { id: string; projectId: string; title: string; body: string; publishedAt: string | null; createdAt: string };
type Project = { id: string; name: string };

/** Client-facing project updates: drafted by the team, visible to the client only after an explicit publish. */
export default function WorkUpdates() {
  const { can } = useInternal();
  const list = useLoad<Upd[]>('/workspace/updates');
  const projects = useLoad<Project[]>('/workspace/projects');
  const pname = new Map((projects.data ?? []).map((p) => [p.id, p.name]));
  const { act, busy } = useAct();
  const [f, setF] = useState({ projectId: '', title: '', body: '' });
  const [edit, setEdit] = useState<{ id: string; title: string; body: string } | null>(null);

  return (
    <>
      <PageHead eyebrow="To the client" title="Updates" />
      {can('create:update') && (
        <form className="panel mb-8 grid gap-4 p-5 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act(() => post('/workspace/updates', { projectId: f.projectId, title: f.title.trim(), body: f.body.trim() }), 'Saved as a draft. Publish it when it is ready for the client.', async () => { setF({ projectId: '', title: '', body: '' }); await list.reload(); }); }}>
          <Field label="Project"><Select className="field" required value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}><option value="">Choose…</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="Title"><input className="field" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <div className="md:col-span-2"><Field label="Update"><textarea className="field min-h-[110px]" required value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field></div>
          <div><button className="btn btn-gold" disabled={busy || !f.projectId || !f.title.trim() || !f.body.trim()}>Save draft</button></div>
        </form>
      )}
      {list.loading && !list.data ? <Loading what="Loading updates" /> : list.error && !list.data ? <ErrorNote message={list.error} retry={list.reload} /> : !list.data?.length ? <Empty>No updates yet.</Empty> : (
        <ul className="panel">
          {list.data.map((u) => (
            <li key={u.id} className="border-b border-[var(--line)] px-5 py-5 last:border-0">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0"><div className="font-medium">{u.title}</div><div className="text-[12.5px] text-muted">{pname.get(u.projectId) ?? 'Project'} · {u.publishedAt ? `published ${shortDate(u.publishedAt)}` : `drafted ${shortDate(u.createdAt)}`}</div></div>
                <StatusPill value={u.publishedAt ? 'published' : 'draft'} />
              </div>
              {edit?.id === u.id ? (
                <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => patch(`/workspace/updates/${u.id}`, { title: edit.title.trim(), body: edit.body.trim() }), 'Draft saved.', async () => { setEdit(null); await list.reload(); }); }}>
                  <input className="field" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required />
                  <textarea className="field min-h-[90px]" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} required />
                  <div className="flex gap-2"><button className="btn btn-line" disabled={busy}>Save</button><button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button></div>
                </form>
              ) : (
                <>
                  <p className="mt-3 whitespace-pre-wrap text-[14.5px] leading-[1.55] text-copy">{u.body}</p>
                  {!u.publishedAt && (
                    <div className="mt-3 flex gap-2">
                      {can('create:update') && <button className="btn btn-ghost !min-h-[34px] text-[13px]" onClick={() => setEdit({ id: u.id, title: u.title, body: u.body })}>Edit draft</button>}
                      {can('publish:update') && <button className="btn btn-gold !min-h-[34px] text-[13px]" disabled={busy} onClick={() => void act(() => post(`/workspace/updates/${u.id}/publish`), 'Published to the client.', list.reload)}>Publish to the client</button>}
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
