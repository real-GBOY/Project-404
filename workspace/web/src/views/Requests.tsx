import { useState } from 'react';
import { PEOPLE, PROJECTS, type ClientRequest, type RequestType } from '../lib/data';
import { day } from '../lib/format';
import { go, projectById, useStore } from '../lib/store';
import { Avatar, Empty, Icon, PageHead, Sheet, SheetHead, Tag } from '../components/ui';
import { CountUp, RiseItem, Stagger } from '../components/motion/Motion';
import { Select } from '../components/Select';

const TYPES: { t: RequestType; d: string }[] = [
  { t: 'Revision', d: 'Change something we made' },
  { t: 'New task', d: 'Add work inside the project' },
  { t: 'Extra service', d: 'Something outside the current scope' },
  { t: 'Support', d: 'A question or a problem' },
];

const STEPS = ['Submitted', 'Picked up', 'In progress', 'Done'];
const stepOf = (r: ClientRequest) => (r.status === 'done' ? 3 : r.status === 'in-progress' ? 2 : r.status === 'in-review' || r.status === 'awaiting-you' ? 1 : 0);

function Detail({ r, onClose }: { r: ClientRequest; onClose: () => void }) {
  const { dispatch } = useStore();
  const step = stepOf(r);
  return (
    <>
      <SheetHead eyebrow={`${r.ref} · ${r.type}`} title={r.title} onClose={onClose} />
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
            <span className="lab !text-gold">Waiting on you</span>
            <p className="text-[15px] leading-[1.5]">{r.log[r.log.length - 1]?.text}</p>
            <div className="flex flex-wrap gap-2">
              <a href="#/messages" className="btn btn-gold">
                Reply in Messages
              </a>
            </div>
          </div>
        )}

        {r.approval === 'pending' && r.status !== 'cancelled' && (
          <p className="rounded-[6px] border border-[var(--line-strong)] p-4 text-[14px] leading-[1.5] text-copy">
            Your AURIC team is checking whether this is part of your current scope. If it isn't, AURIC will agree it with you and approve it before any work starts.
          </p>
        )}
        {r.approval === 'approved' && r.type === 'Extra service' && (
          <p className="rounded-[6px] border border-[var(--line-strong)] p-4 text-[14px] leading-[1.5] text-copy">
            AURIC approved this as additional work{r.approvalNote ? `: ${r.approvalNote}` : '.'}
          </p>
        )}
        {r.mine && ['submitted', 'in-review', 'awaiting-you'].includes(r.status) && (
          <div>
            <button className="btn btn-line" onClick={() => void dispatch({ type: 'cancel', id: r.id })}>
              Cancel this request
            </button>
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
  const [projectId, setProjectId] = useState(project && active.some((p) => p.id === project) ? project : (active[0]?.id ?? ''));
  const [type, setType] = useState<RequestType>('Revision');
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [preferred, setPreferred] = useState('');
  const [priority, setPriority] = useState<'Normal' | 'High'>('Normal');
  const [tried, setTried] = useState(false);

  const ok = title.trim().length > 2 && detail.trim().length > 5;

  if (active.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 p-7">
        <h2 className="h3">No project to ask about yet</h2>
        <p className="copy !text-[14px]">Requests belong to a project. Your AURIC team will set one up, and you can ask for anything here as soon as they do.</p>
        <button className="btn btn-line" onClick={onClose}>Close</button>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!ok) return;
        dispatch({
          type: 'request',
          request: { projectId, type, title: title.trim(), detail: detail.trim(), preferred: preferred || undefined, priority },
        });
        onClose();
      }}
      className="flex flex-1 flex-col"
    >
      <SheetHead eyebrow="New request" title="What do you need?" onClose={onClose} />
      <div className="flex flex-col gap-7 px-5 py-6 md:px-7">
        <label className="flex flex-col gap-2">
          <span className="lab">Project</span>
          <Select className="field" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {active.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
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
          <textarea className="field min-h-[120px] resize-y" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="What should change, where, and why. Paste links to anything we should look at." aria-invalid={tried && detail.trim().length <= 5} />
          {tried && detail.trim().length <= 5 && <span className="text-[12.5px] text-gold">Tell the team a little more.</span>}
        </label>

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

const COLUMNS: { key: string; label: string; match: (r: ClientRequest) => boolean }[] = [
  { key: 'sent', label: 'Sent', match: (r) => r.status === 'submitted' },
  { key: 'review', label: 'Reviewing', match: (r) => r.status === 'in-review' || r.status === 'awaiting-you' },
  { key: 'progress', label: 'In progress', match: (r) => r.status === 'in-progress' },
  { key: 'done', label: 'Done', match: (r) => ['done', 'declined', 'cancelled'].includes(r.status) },
];
const TYPE_ICON: Record<string, string> = { Revision: 'deliverables', 'New task': 'plus', 'Extra service': 'sun', Support: 'support' };

/** One request as a card on the board: an icon for its type, the title, and who has it. */
function Card({ r }: { r: ClientRequest }) {
  const waiting = r.status === 'awaiting-you';
  const closed = r.status === 'declined' || r.status === 'cancelled';
  return (
    <RiseItem as="li">
      <a href={`#/requests/${r.id}`} className={`group flex flex-col gap-3 rounded-[8px] border p-4 transition-colors ${waiting ? 'border-gold bg-[rgba(220,167,51,.06)]' : 'border-[var(--line)] bg-ink hover:border-[var(--line-strong)]'} ${closed ? 'opacity-55' : ''}`}>
        <span className="flex items-center justify-between gap-2">
          <span className={`grid h-8 w-8 place-items-center rounded-full ${waiting ? 'bg-gold text-[#141414]' : 'border border-[var(--line-strong)] text-muted'}`}>
            <Icon name={TYPE_ICON[r.type] ?? 'requests'} size={14} />
          </span>
          {r.approval === 'pending' && !closed && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-gold">Scope check</span>}
          {waiting && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-gold">Your turn</span>}
          {r.status === 'declined' && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Declined</span>}
        </span>
        <span className="text-[14.5px] font-medium leading-[1.35] transition-colors group-hover:text-gold">{r.title}</span>
        <span className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">{projectById(r.projectId)?.name}</span>
          {r.owner ? <Avatar id={r.owner} size={22} /> : <span className="h-[22px] w-[22px] rounded-full border border-dashed border-[var(--line-strong)]" title="Being assigned" />}
        </span>
      </a>
    </RiseItem>
  );
}

export default function Requests({ id, compose, project }: { id?: string; compose?: boolean; project?: string }) {
  const { s } = useStore();
  const selected = s.requests.find((r) => r.id === id);
  const close = () => go('#/requests');

  return (
    <>
      <PageHead eyebrow="Ask anything" title="Requests">
        <a href="#/requests/new" className="btn btn-gold">
          <Icon name="plus" size={16} /> New request
        </a>
      </PageHead>

      {s.requests.length === 0 ? (
        <Empty>No requests yet.</Empty>
      ) : (
        <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const items = s.requests.filter(col.match);
            return (
              <section key={col.key} className="w-[78vw] shrink-0 snap-start rounded-[8px] border border-[var(--line)] bg-bg p-3 md:w-auto">
                <header className="mb-3 flex items-center justify-between px-1">
                  <span className="lab">{col.label}</span>
                  <CountUp value={items.length} className="font-display text-[18px] font-bold tracking-[-0.04em]" />
                </header>
                <Stagger as="ol" className="flex flex-col gap-2" step={0.05}>
                  {items.map((r) => (
                    <Card key={r.id} r={r} />
                  ))}
                  {items.length === 0 && <li className="rounded-[8px] border border-dashed border-[var(--line)] py-6 text-center font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Empty</li>}
                </Stagger>
              </section>
            );
          })}
        </div>
      )}

      <Sheet open={!!selected} onClose={close} label="Request">
        {selected && <Detail r={selected} onClose={close} />}
      </Sheet>
      <Sheet open={!!compose} onClose={close} label="New request">
        {compose && <Compose onClose={close} project={project} />}
      </Sheet>
    </>
  );
}
