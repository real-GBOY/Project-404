import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { PEOPLE, PROJECTS, type ClientRequest, type RequestType } from '../lib/data';
import { day } from '../lib/format';
import { go, projectById, useStore } from '../lib/store';
import { Avatar, Empty, Icon, PageHead, Sheet, SheetHead, Tag } from '../components/ui';

const TYPES: { t: RequestType; d: string }[] = [
  { t: 'Revision', d: 'Change something we made' },
  { t: 'New task', d: 'Add work inside the project' },
  { t: 'Extra service', d: 'Something outside the current scope' },
  { t: 'Support', d: 'A question or a problem' },
];

const STEPS = ['Submitted', 'Picked up', 'In progress', 'Done'];
const stepOf = (r: ClientRequest) => (r.status === 'done' ? 3 : r.status === 'in-progress' ? 2 : r.status === 'awaiting-you' ? 1 : 0);

function Row({ r }: { r: ClientRequest }) {
  const p = projectById(r.projectId);
  return (
    <a href={`#/requests/${r.id}`} className="group grid gap-3 border-b border-[var(--line)] px-1 py-5 transition-colors hover:bg-bg md:grid-cols-[90px_minmax(0,1fr)_170px_190px_20px] md:items-center md:gap-6 md:px-5">
      <span className="flex items-center justify-between gap-3 md:block">
        <span className="font-mono text-[12px] text-muted">{r.id}</span>
        <span className="md:hidden">
          <Tag kind="request" status={r.status} />
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-[15.5px] transition-colors group-hover:text-gold">{r.title}</span>
        <span className="text-[13px] text-muted">
          {r.type} · {p?.name}
          {r.priority === 'High' && <span className="text-gold"> · High priority</span>}
        </span>
      </span>
      <span className="hidden text-[13.5px] text-copy md:block">
        {r.owner ? (
          <span className="flex items-center gap-2">
            <Avatar id={r.owner} size={24} /> {PEOPLE[r.owner].name.split(' ')[0]}
          </span>
        ) : (
          <span className="text-muted">Being assigned</span>
        )}
      </span>
      <span className="hidden md:block">
        <Tag kind="request" status={r.status} />
      </span>
      <Icon name="arrow" size={16} className="hidden text-muted transition-colors group-hover:text-gold md:block" />
    </a>
  );
}

function Detail({ r, onClose }: { r: ClientRequest; onClose: () => void }) {
  const { dispatch } = useStore();
  const step = stepOf(r);
  return (
    <>
      <SheetHead eyebrow={`${r.id} · ${r.type}`} title={r.title} onClose={onClose} />
      <div className="flex flex-col gap-8 px-5 py-6 md:px-7">
        <div className="flex flex-wrap items-center gap-4">
          <Tag kind="request" status={r.status} />
          <span className="text-[13px] text-muted">
            {projectById(r.projectId)?.name} · sent {day(r.created)}
          </span>
        </div>

        {/* Status track */}
        <ol className="grid grid-cols-4 gap-2" aria-label="Request progress">
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-col gap-2">
              <span className={`h-[3px] ${i <= step ? 'bg-gold' : 'bg-[rgba(244,241,232,.12)]'}`} />
              <span className={`text-[12px] ${i <= step ? 'text-cream' : 'text-muted'}`}>{s}</span>
            </li>
          ))}
        </ol>

        {r.status === 'awaiting-you' && (
          <div className="flex flex-col gap-4 rounded-[6px] border border-gold p-5">
            <span className="lab !text-gold">Needs your go-ahead</span>
            <p className="text-[15px] leading-[1.5]">{r.log[r.log.length - 1].text}</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-gold" onClick={() => dispatch({ type: 'go-ahead', id: r.id })}>
                <Icon name="check" size={16} /> Go ahead
              </button>
              <a href={`#/messages/t-${r.projectId}`} className="btn btn-line">
                Discuss first
              </a>
            </div>
          </div>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="lab">What you asked</h3>
          <p className="text-[15px] leading-[1.55] text-copy">{r.detail}</p>
          {r.files.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {r.files.map((f) => (
                <li key={f} className="flex items-center gap-2 rounded-[4px] border border-[var(--line)] px-3 py-2 text-[13px]">
                  <Icon name="clip" size={14} className="text-muted" /> {f}
                </li>
              ))}
            </ul>
          )}
        </section>

        <dl className="grid grid-cols-2 gap-5 border-t border-[var(--line)] pt-5 text-[14px]">
          <div>
            <dt className="lab mb-2 !text-[10px]">Owner</dt>
            <dd className="flex items-center gap-2">
              {r.owner ? (
                <>
                  <Avatar id={r.owner} size={24} /> {PEOPLE[r.owner].name}
                </>
              ) : (
                <span className="text-muted">Being assigned</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="lab mb-2 !text-[10px]">Preferred by</dt>
            <dd>{r.preferred ? day(r.preferred) : <span className="text-muted">No date set</span>}</dd>
          </div>
        </dl>

        <section>
          <h3 className="lab mb-4">History</h3>
          <ol>
            {[...r.log].reverse().map((l, i) => (
              <li key={i} className="flex gap-4 border-t border-[var(--line)] py-3 text-[14px]">
                <span className="w-[54px] shrink-0 text-muted">{day(l.date)}</span>
                <span className="text-copy">{l.text}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}

function Compose({ onClose, project }: { onClose: () => void; project?: string }) {
  const { dispatch } = useStore();
  const active = PROJECTS.filter((p) => p.status !== 'complete');
  const [projectId, setProjectId] = useState(project && active.some((p) => p.id === project) ? project : active[0].id);
  const [type, setType] = useState<RequestType>('Revision');
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [preferred, setPreferred] = useState('');
  const [priority, setPriority] = useState<'Normal' | 'High'>('Normal');
  const [files, setFiles] = useState<string[]>([]);
  const [tried, setTried] = useState(false);

  const ok = title.trim().length > 2 && detail.trim().length > 5;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!ok) return;
        dispatch({
          type: 'request',
          request: { projectId, type, title: title.trim(), detail: detail.trim(), preferred: preferred || undefined, priority, files },
        });
        onClose();
      }}
      className="flex flex-1 flex-col"
    >
      <SheetHead eyebrow="New request" title="What do you need?" onClose={onClose} />
      <div className="flex flex-col gap-7 px-5 py-6 md:px-7">
        <label className="flex flex-col gap-2">
          <span className="lab">Project</span>
          <select className="field" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {active.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="lab mb-2">Type</legend>
          <div className="grid grid-cols-2 gap-2">
            {TYPES.map((x) => (
              <button
                type="button"
                key={x.t}
                aria-pressed={type === x.t}
                onClick={() => setType(x.t)}
                className={`flex flex-col items-start gap-1 rounded-[4px] border p-3 text-left transition-colors ${type === x.t ? 'border-gold bg-[rgba(220,167,51,.08)]' : 'border-[var(--line-strong)] hover:border-gold'}`}
              >
                <span className={`text-[14px] font-medium ${type === x.t ? 'text-gold' : ''}`}>{x.t}</span>
                <span className="text-[12px] leading-[1.35] text-muted">{x.d}</span>
              </button>
            ))}
          </div>
          {type === 'Extra service' && <p className="mt-1 text-[12.5px] text-copy">We'll send you an estimate first. Nothing outside the scope starts without your go-ahead.</p>}
        </fieldset>

        <label className="flex flex-col gap-2">
          <span className="lab">Title</span>
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Use the sunset shot in the opening" aria-invalid={tried && title.trim().length <= 2} />
          {tried && title.trim().length <= 2 && <span className="text-[12.5px] text-gold">Give the request a short title.</span>}
        </label>

        <label className="flex flex-col gap-2">
          <span className="lab">Details</span>
          <textarea className="field min-h-[120px] resize-y" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="What should change, where, and why. Links help." aria-invalid={tried && detail.trim().length <= 5} />
          {tried && detail.trim().length <= 5 && <span className="text-[12.5px] text-gold">Tell the team a little more.</span>}
        </label>

        <div className="flex flex-col gap-2">
          <span className="lab">Files and references</span>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-[4px] border border-dashed border-[var(--line-strong)] px-4 py-5 text-[14px] text-copy transition-colors hover:border-gold hover:text-gold">
            <Icon name="clip" size={16} /> Attach files
            <input type="file" multiple className="sr-only" onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? []).map((f) => f.name)])} />
          </label>
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={f + i} className="flex items-center gap-2 rounded-[4px] border border-[var(--line)] py-1 pl-3 pr-1 text-[13px]">
                  {f}
                  <button type="button" aria-label={`Remove ${f}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="grid h-7 w-7 place-items-center text-muted hover:text-gold">
                    <Icon name="close" size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <span className="text-[12px] text-muted">Demo: only the file names are kept. Nothing is uploaded.</span>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-2">
            <span className="lab">Preferred by</span>
            <input type="date" min="2026-11-15" className="field" value={preferred} onChange={(e) => setPreferred(e.target.value)} />
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="lab mb-2">Priority</legend>
            <div className="flex gap-2">
              {(['Normal', 'High'] as const).map((p) => (
                <button type="button" key={p} aria-pressed={priority === p} onClick={() => setPriority(p)} className="chip !min-h-[44px] flex-1">
                  {p}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </div>

      <div className="sticky bottom-0 mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] bg-bg px-5 py-4 md:px-7">
        <span className="hidden text-[12.5px] text-muted sm:block">Your account lead sees it right away.</span>
        <div className="flex flex-1 justify-end gap-2 sm:flex-none">
          <button type="button" className="btn btn-line" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-gold">
            Send request
          </button>
        </div>
      </div>
    </form>
  );
}

export default function Requests({ id, compose, project }: { id?: string; compose?: boolean; project?: string }) {
  const { s } = useStore();
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const list = s.requests.filter((r) => (tab === 'open' ? r.status !== 'done' : r.status === 'done'));
  const selected = s.requests.find((r) => r.id === id);
  const close = () => go('#/requests');

  return (
    <>
      <PageHead eyebrow="Requests" title="Ask for anything. Follow it to done.">
        <a href="#/requests/new" className="btn btn-gold">
          <Icon name="plus" size={16} /> New request
        </a>
      </PageHead>

      <div className="mb-4 flex gap-2" role="tablist" aria-label="Request status">
        <button role="tab" aria-selected={tab === 'open'} onClick={() => setTab('open')} className="chip">
          Open · {s.requests.filter((r) => r.status !== 'done').length}
        </button>
        <button role="tab" aria-selected={tab === 'done'} onClick={() => setTab('done')} className="chip">
          Completed · {s.requests.filter((r) => r.status === 'done').length}
        </button>
      </div>

      <div className="lab hidden grid-cols-[90px_minmax(0,1fr)_170px_190px_20px] gap-6 border-b border-[var(--line)] px-5 pb-3 !text-[10px] md:grid">
        <span>ID</span>
        <span>Request</span>
        <span>Owner</span>
        <span>Status</span>
        <span />
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {list.length ? list.map((r) => <Row key={r.id} r={r} />) : <Empty>No requests here yet.</Empty>}
        </motion.div>
      </AnimatePresence>

      <Sheet open={!!selected} onClose={close} label="Request">
        {selected && <Detail r={selected} onClose={close} />}
      </Sheet>
      <Sheet open={!!compose} onClose={close} label="New request">
        {compose && <Compose onClose={close} project={project} />}
      </Sheet>
    </>
  );
}
