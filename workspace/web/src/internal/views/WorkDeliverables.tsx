import { useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { RiseItem, Stagger } from '../../components/motion/Motion';

const KIND_ICON: Record<string, string> = { video: 'play', design: 'deliverables', document: 'requests', build: 'projects', other: 'deliverables' };
import { ErrorNote, Field, Loading, label, post, shortDate, StatusPill, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { Select } from '../../components/Select';

type Del = {
  id: string; projectId: string; title: string; kind: string; status: string; currentVersion: number; publishedAt: string | null;
  versions?: { id: string; version: number; externalUrl: string | null; note: string; createdAt: string }[];
  decisions?: { id: string; version: number; decision: string; comment: string; decidedBy: string; createdAt: string }[];
};
type Project = { id: string; name: string };

export default function WorkDeliverables({ id }: { id?: string }) {
  const { can } = useInternal();
  const list = useLoad<Del[]>('/workspace/deliverables');
  const projects = useLoad<Project[]>('/workspace/projects');
  const pname = new Map((projects.data ?? []).map((p) => [p.id, p.name]));
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ projectId: '', title: '', kind: 'video', url: '', note: '' });
  const sel = (list.data ?? []).find((d) => d.id === id);

  return (
    <>
      <PageHead eyebrow="Client review" title="Deliverables">
        {can('create:deliverable') && <button className="btn btn-gold" onClick={() => setOpen(!open)}>{open ? 'Close' : 'New deliverable'}</button>}
      </PageHead>
      {open && (
        <form className="panel mb-8 grid gap-4 p-5 md:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          void act(() => post('/workspace/deliverables', { projectId: f.projectId, title: f.title.trim(), kind: f.kind, ...(f.url ? { firstVersion: { externalUrl: f.url.trim(), note: f.note.trim() } } : {}) }), 'Saved as a draft. The client cannot see it until you publish.', async () => { setOpen(false); setF({ projectId: '', title: '', kind: 'video', url: '', note: '' }); await list.reload(); });
        }}>
          <Field label="Project"><Select className="field" required value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}><option value="">Choose…</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="Title"><input className="field" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Type"><Select className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{['video', 'design', 'document', 'build', 'other'].map((k) => <option key={k}>{k}</option>)}</Select></Field>
          <Field label="Link to the work" hint="Required before it can be published."><input className="field" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" /></Field>
          <div className="md:col-span-2"><Field label="What changed in this version"><input className="field" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field></div>
          <div><button className="btn btn-gold" disabled={busy || !f.projectId || !f.title.trim()}>Save draft</button></div>
        </form>
      )}
      {list.loading && !list.data ? <Loading what="Loading deliverables" /> : list.error && !list.data ? <ErrorNote message={list.error} retry={list.reload} /> : !list.data?.length ? <Empty>No deliverables yet.</Empty> : (
        <Stagger className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" step={0.05}>
          {list.data.map((d) => (
            <RiseItem key={d.id}>
              <a href={`#/work/deliverables/${d.id}`} data-cursor="view" className={`group flex h-full flex-col gap-4 rounded-[8px] border p-5 transition-colors ${d.status === 'draft' ? 'border-dashed border-[var(--line-strong)] bg-ink' : 'border-[var(--line)] bg-bg hover:border-[var(--line-strong)]'}`}>
                <span className="grid aspect-[16/9] place-items-center rounded-[6px] border border-[var(--line)] bg-surface">
                  <span className="grid h-12 w-12 place-items-center rounded-full border border-gold text-gold">
                    <Icon name={KIND_ICON[d.kind] ?? 'deliverables'} size={20} />
                  </span>
                </span>
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium transition-colors group-hover:text-gold">{d.title}</span>
                    <span className="block truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">{pname.get(d.projectId) ?? 'Project'} · v{d.currentVersion}</span>
                  </span>
                  <StatusPill value={d.status} />
                </span>
              </a>
            </RiseItem>
          ))}
        </Stagger>
      )}
      <Sheet open={!!id} onClose={() => { window.location.hash = '/work/deliverables'; }} label="Deliverable">
        {id && sel ? <Detail key={sel.id} d={sel} project={pname.get(sel.projectId) ?? 'Project'} reload={list.reload} /> : id ? <Loading /> : null}
      </Sheet>
    </>
  );
}

function Detail({ d, project, reload }: { d: Del; project: string; reload: () => Promise<void> }) {
  const { can } = useInternal();
  const { act, busy } = useAct();
  const full = useLoad<Del>(`/workspace/deliverables/${d.id}`);
  const [v, setV] = useState({ url: '', note: '' });
  const x = full.data ?? d;
  const refresh = async () => { await Promise.all([reload(), full.reload()]); };

  return (
    <>
      <SheetHead eyebrow={`${project} · ${label(x.kind)}`} title={x.title} onClose={() => { window.location.hash = '/work/deliverables'; }} />
      <div className="flex flex-col gap-7 px-5 py-6 md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatusPill value={x.status} />
          {x.status === 'draft' && can('publish:deliverable') && (
            <button className="btn btn-gold" disabled={busy || x.currentVersion < 1} title={x.currentVersion < 1 ? 'Add a version first.' : undefined} onClick={() => void act(() => post(`/workspace/deliverables/${x.id}/publish`), 'Published. The client can now review it.', refresh)}>Publish to the client</button>
          )}
        </div>
        {x.status === 'draft' && <p className="text-[13.5px] text-muted">This is a draft. The client cannot see it until you publish it.</p>}

        <section>
          <h3 className="lab mb-3">Versions</h3>
          <ol>
            {(full.data?.versions ?? []).slice().reverse().map((ver) => (
              <li key={ver.id} className="border-t border-[var(--line)] py-3 text-[14.5px]">
                <div className="flex justify-between gap-3"><span className="font-medium">v{ver.version}</span><span className="text-[12.5px] text-muted">{shortDate(ver.createdAt)}</span></div>
                {ver.externalUrl && <a className="break-all text-[13.5px] text-gold underline-offset-4 hover:underline" href={ver.externalUrl} target="_blank" rel="noreferrer">{ver.externalUrl}</a>}
                {ver.note && <p className="text-[13.5px] text-muted">{ver.note}</p>}
              </li>
            ))}
          </ol>
          {can('update:deliverable') && (
            <form className="mt-4 flex flex-col gap-3 border-t border-[var(--line)] pt-4" onSubmit={(e) => { e.preventDefault(); void act(() => post(`/workspace/deliverables/${x.id}/versions`, { externalUrl: v.url.trim(), note: v.note.trim() }), x.publishedAt ? 'New version added. The client is asked to review it again.' : 'Version added.', async () => { setV({ url: '', note: '' }); await refresh(); }); }}>
              <Field label="Add a version"><input className="field" type="url" required placeholder="https://" value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} /></Field>
              <input className="field" placeholder="What changed" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
              <button className="btn btn-line self-start" disabled={busy}>Add version</button>
            </form>
          )}
        </section>

        <section>
          <h3 className="lab mb-3">Client decisions</h3>
          {(full.data?.decisions ?? []).length === 0 ? <p className="copy !text-[14px]">No decisions yet.</p> : (
            <ol>{(full.data?.decisions ?? []).map((dec) => (
              <li key={dec.id} className="border-t border-[var(--line)] py-3 text-[14px]">
                <span className={dec.decision === 'approved' ? 'text-ok' : 'text-gold'}>{dec.decision === 'approved' ? 'Approved' : 'Changes requested'}</span> v{dec.version} · {shortDate(dec.createdAt)}
                {dec.comment && <p className="text-[13.5px] text-muted">{dec.comment}</p>}
              </li>
            ))}</ol>
          )}
        </section>
      </div>
    </>
  );
}
