import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { CLIENT, PEOPLE, can, type Deliverable } from '../lib/data';
import { day } from '../lib/format';
import { go, projectById, useStore } from '../lib/store';
import { Avatar, EASE, Empty, Icon, PageHead, Sheet, SheetHead, Tag } from '../components/ui';

const KIND_ICON: Record<Deliverable['kind'], string> = { Video: 'play', Design: 'deliverables', Document: 'requests', Build: 'projects' };

/** A neutral card for a deliverable. The real file or link opens from "Open", so nothing here pretends to be a player. */
function Preview({ d, v, large = false }: { d: Deliverable; v: number; large?: boolean }) {
  return (
    <div className="relative grid aspect-video place-items-center overflow-hidden rounded-[4px] border border-[var(--line)] bg-surface">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-full border border-gold text-gold">
          <Icon name={KIND_ICON[d.kind]} size={large ? 22 : 18} />
        </span>
        <span className={`font-display font-normal tracking-[-0.005em] ${large ? 'text-[22px]' : 'text-[15px]'}`}>{d.title}</span>
        <span className="lab !text-[10px]">
          {d.kind} · v{v}
        </span>
      </div>
    </div>
  );
}

function Review({ d, onClose }: { d: Deliverable; onClose: () => void }) {
  const { dispatch } = useStore();
  const [v, setV] = useState(d.versions[0].v);
  const [mode, setMode] = useState<'idle' | 'changes'>('idle');
  const [note, setNote] = useState('');
  const version = d.versions.find((x) => x.v === v)!;
  const latest = v === d.versions[0].v;
  const p = projectById(d.projectId);

  return (
    <>
      <SheetHead eyebrow={`${p?.name} · ${d.kind}`} title={d.title} onClose={onClose} />
      <div className="flex flex-col gap-7 px-5 py-6 md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tag kind="deliverable" status={d.status} />
          {version.url && (
            <a href={version.url} target="_blank" rel="noreferrer" className="btn btn-line !min-h-[34px] text-[13px]">
              <Icon name="download" size={14} /> Open v{v}
            </a>
          )}
        </div>

        <Preview d={d} v={v} large />

        {/* Version history */}
        <section>
          <h3 className="lab mb-3">Versions</h3>
          <div role="tablist" aria-label="Versions" className="mb-4 flex gap-2">
            {d.versions.map((x) => (
              <button key={x.v} role="tab" aria-selected={x.v === v} onClick={() => setV(x.v)} className="chip">
                v{x.v}
                {x.v === d.versions[0].v ? ' · latest' : ''}
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={v} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25, ease: EASE }} className="flex gap-3 border-t border-[var(--line)] pt-4">
              <Avatar id={version.by} size={28} />
              <div className="flex flex-col gap-1">
                <span className="text-[13px] text-muted">
                  {PEOPLE[version.by].name} · {day(version.date)}
                </span>
                <p className="text-[15px] leading-[1.5]">{version.note || 'No note for this version.'}</p>
                {d.decisions.filter((x) => x.v === version.v).map((x, i) => (
                  <p key={i} className="text-[13.5px] text-muted">
                    {PEOPLE[x.by].name} {x.decision === 'approved' ? 'approved this version' : 'asked for changes'} · {day(x.at)}
                    {x.comment ? `: ${x.comment}` : ''}
                  </p>
                ))}
              </div>
            </motion.div>
          </AnimatePresence>
        </section>

        {/* Actions */}
        {d.status === 'awaiting' && latest && !can('approve:deliverable') && (
          <p className="rounded-[6px] border border-[var(--line-strong)] p-4 text-[14px] leading-[1.5] text-copy">
            This is waiting for a decision from an administrator at {CLIENT.company}. You can still follow it and discuss it in Messages.
          </p>
        )}
        {d.status === 'awaiting' && latest && can('approve:deliverable') && (
          <section className="flex flex-col gap-4 rounded-[6px] border border-[var(--line-strong)] p-5">
            <span className="lab !text-gold">Your review</span>
            <AnimatePresence mode="wait" initial={false}>
              {mode === 'idle' ? (
                <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-wrap gap-2">
                  <button className="btn btn-gold" onClick={() => void dispatch({ type: 'approve', id: d.id })}>
                    <Icon name="check" size={16} /> Approve v{v}
                  </button>
                  <button className="btn btn-line" onClick={() => setMode('changes')}>
                    Request changes
                  </button>
                </motion.div>
              ) : (
                <motion.form
                  key="changes"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (note.trim().length < 4) return;
                    dispatch({ type: 'changes', id: d.id, note: note.trim() });
                  }}
                >
                  <label className="flex flex-col gap-2">
                    <span className="text-[14px]">What should change?</span>
                    <textarea autoFocus className="field min-h-[110px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder={d.kind === 'Video' ? 'e.g. At 0:42, hold the pool shot two seconds longer.' : 'Be as specific as you can.'} />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" disabled={note.trim().length < 4} className="btn btn-gold">
                      Send changes
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setMode('idle')}>
                      Back
                    </button>
                  </div>
                  <span className="text-[12.5px] text-muted">This becomes a revision request your team can track.</span>
                </motion.form>
              )}
            </AnimatePresence>
          </section>
        )}
        {d.status === 'approved' && <p className="text-[14px] text-ok">You approved this deliverable.</p>}
        {d.status === 'changes' && (
          <p className="text-[14px] text-copy">
            Changes requested. <a href="#/requests" className="text-gold underline-offset-4 hover:underline">Follow it in Requests</a>.
          </p>
        )}

      </div>
    </>
  );
}

export default function Deliverables({ id }: { id?: string }) {
  const { s } = useStore();
  const [filter, setFilter] = useState<'awaiting' | 'approved' | 'all'>('all');
  const list = s.deliverables.filter((d) => filter === 'all' || (filter === 'awaiting' ? d.status !== 'approved' : d.status === 'approved'));
  const selected = s.deliverables.find((d) => d.id === id);
  const close = () => go('#/deliverables');
  const waiting = s.deliverables.filter((d) => d.status === 'awaiting').length;

  return (
    <>
      <PageHead eyebrow="Deliverables" title="Review, approve, and keep every version." />
      <div className="mb-6 flex gap-2" role="tablist" aria-label="Filter deliverables">
        {(
          [
            ['all', 'All'],
            ['awaiting', `To review · ${waiting}`],
            ['approved', 'Approved'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className="chip">
            {l}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <Empty>Nothing to review right now.</Empty>
      ) : (
        <motion.ul layout className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {list.map((d) => (
              <motion.li key={d.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                <a href={`#/deliverables/${d.id}`} className="group flex h-full flex-col gap-4">
                  <div className={`pointer-events-none overflow-hidden rounded-[6px] border p-3 transition-colors ${d.status === 'awaiting' ? 'border-[var(--line-strong)]' : 'border-[var(--line)]'} group-hover:border-gold`}>
                    <Preview d={d} v={d.versions[0].v} />
                  </div>
                  <div className="flex flex-col gap-2">
                    <span className="flex items-center justify-between gap-3">
                      <span className="lab !text-[10px]">
                        {projectById(d.projectId)?.name} · {d.kind}
                      </span>
                      <span className="font-mono text-[11px] text-muted">v{d.versions[0].v}</span>
                    </span>
                    <span className="font-display text-[18px] font-normal leading-[1.1] tracking-[-0.005em] transition-colors group-hover:text-gold">{d.title}</span>
                    <span className="flex items-center justify-between gap-3">
                      <Tag kind="deliverable" status={d.status} />
                      <span className="text-[12.5px] text-muted">{day(d.versions[0].date)}</span>
                    </span>
                  </div>
                </a>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      )}

      <Sheet open={!!selected} onClose={close} label="Review deliverable" wide>
        {selected && <Review d={selected} onClose={close} />}
      </Sheet>
    </>
  );
}
