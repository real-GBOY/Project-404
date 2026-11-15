import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { CLIENT, PEOPLE, type Deliverable } from '../lib/data';
import { day } from '../lib/format';
import { go, projectById, useStore } from '../lib/store';
import { AuricMark, Avatar, EASE, Empty, Icon, PageHead, Sheet, SheetHead, Tag } from '../components/ui';

/**
 * Drawn previews of each kind of deliverable, built from the brand's own shapes and type
 * rather than stock screenshots. The real product would show the actual file here.
 */
function Preview({ d, v, large = false }: { d: Deliverable; v: number; large?: boolean }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => setPlaying(false), [d.id, v]);

  if (d.kind === 'Video') {
    return (
      <div className="relative aspect-video overflow-hidden rounded-[4px] bg-[#070708]">
        {/* layered horizon: sea, sun, marina skyline */}
        <div className="absolute inset-x-0 bottom-0 h-[42%] bg-[#0f1416]" />
        <div className="absolute left-1/2 top-[30%] aspect-square w-[15%] -translate-x-1/2 rounded-full bg-gold opacity-90" />
        <div className="absolute inset-x-0 bottom-[42%] h-px bg-[rgba(220,167,51,.5)]" />
        <div className="absolute bottom-[42%] left-[8%] flex items-end gap-[3%]">
          {[18, 30, 22, 40, 26].map((h, i) => (
            <span key={i} className="w-[14px] bg-[#16181a] md:w-[22px]" style={{ height: h * (large ? 2 : 1.1) }} />
          ))}
        </div>
        {large && (
          <div className="absolute inset-x-[8%] bottom-[16%]">
            <span className="font-display text-[clamp(16px,2.4vw,30px)] font-bold tracking-[-0.04em] text-cream">Halden. Arrive slowly.</span>
          </div>
        )}
        {large ? (
          <button type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause preview' : 'Play preview'} className="absolute inset-0 grid place-items-center">
            {!playing && (
              <span className="grid h-14 w-14 place-items-center rounded-full bg-cream text-[#141414] transition-transform hover:scale-105">
                <Icon name="play" size={20} />
              </span>
            )}
          </button>
        ) : (
          <span className="absolute inset-0 grid place-items-center">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-cream text-[#141414]">
              <Icon name="play" size={16} />
            </span>
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-[rgba(0,0,0,.6)] to-transparent px-4 pb-3 pt-6">
          <span className="font-mono text-[11px] text-cream">{playing ? '0:12' : '0:00'} / 1:32</span>
          <span className="h-[3px] flex-1 bg-[rgba(244,241,232,.2)]">
            <motion.span className="block h-full origin-left bg-gold" animate={{ scaleX: playing ? 1 : 0.0 }} transition={{ duration: playing ? 92 : 0.3, ease: 'linear' }} />
          </span>
          <span className="lab !text-[9.5px] !text-cream">v{v}</span>
        </div>
      </div>
    );
  }

  if (d.kind === 'Build') {
    return (
      <div className="overflow-hidden rounded-[4px] border border-[var(--line-strong)] bg-[#efe9dc] text-[#141414]">
        <div className="flex h-6 items-center gap-[5px] bg-[#e3dccc] px-3">
          {[0, 1, 2].map((i) => (
            <i key={i} className="block h-[7px] w-[7px] rounded-full bg-[#c8c0ae]" />
          ))}
          <span className="ml-3 font-mono text-[9.5px] text-[#6d665a]">staging.halden-hotels.com</span>
        </div>
        <div className={`flex flex-col gap-3 p-4 ${large ? 'md:p-8' : ''}`}>
          <div className="flex items-center justify-between">
            <span className="font-display text-[12px] font-bold tracking-[-0.02em]">HALDEN</span>
            <span className="flex gap-1">
              {['Marina', 'Old Town', 'Dunes'].map((x, i) => (
                <span key={x} className={`rounded-full px-2 py-[2px] text-[8.5px] ${i === 0 ? 'bg-[#141414] text-[#efe9dc]' : 'border border-[#141414]/30'}`}>
                  {x}
                </span>
              ))}
            </span>
          </div>
          <div className="relative aspect-[16/7] overflow-hidden rounded-[2px] bg-[#1d2a2c]">
            <span className="absolute bottom-0 left-0 right-0 h-1/3 bg-[#2c3f42]" />
            <span className="absolute right-[18%] top-[22%] aspect-square w-[12%] rounded-full bg-[#e7b85a]" />
            <span className={`absolute bottom-[14%] left-[5%] font-display font-bold tracking-[-0.04em] text-[#efe9dc] ${large ? 'text-[clamp(16px,3vw,34px)]' : 'text-[15px]'}`}>Stay by the water.</span>
          </div>
          <div className="grid grid-cols-4 gap-2 rounded-[3px] border border-[#141414]/15 p-2">
            {['Check in', 'Check out', 'Guests', ''].map((x, i) =>
              i < 3 ? (
                <span key={i} className="flex flex-col">
                  <span className="text-[7.5px] uppercase tracking-wider text-[#6d665a]">{x}</span>
                  <span className="text-[10px] font-medium">{['18 Dec', '21 Dec', '2 adults'][i]}</span>
                </span>
              ) : (
                <span key={i} className="grid place-items-center rounded-[2px] bg-[#141414] text-[9px] font-medium text-[#efe9dc]">
                  Book
                </span>
              ),
            )}
          </div>
        </div>
      </div>
    );
  }

  if (d.kind === 'Document') {
    return (
      <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[4px] bg-surface">
        <div className="relative h-[78%] aspect-[3/4]">
          <span className="absolute inset-0 translate-x-[10%] translate-y-[-6%] rotate-[4deg] rounded-[2px] bg-[#2a2a2e]" />
          <span className="absolute inset-0 translate-x-[5%] translate-y-[-3%] rotate-[2deg] rounded-[2px] bg-[#3a3a3f]" />
          <div className="absolute inset-0 flex flex-col justify-between rounded-[2px] bg-cream p-[9%] text-[#141414]">
            <AuricMark size={large ? 28 : 16} className="text-gold" />
            <div className="flex flex-col gap-1">
              <span className="font-display font-bold leading-[1] tracking-[-0.04em]" style={{ fontSize: large ? 26 : 13 }}>
                {d.title}
              </span>
              <span className="font-mono text-[8px] uppercase tracking-wider text-[#6d665a]">{CLIENT.company} · v{v}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Design
  return (
    <div className="grid aspect-[4/3] grid-cols-3 gap-2 overflow-hidden rounded-[4px] bg-surface p-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className={`flex flex-col gap-1 rounded-[2px] p-2 ${i === 0 ? 'col-span-2 row-span-1 bg-[#1d2a2c]' : 'bg-[#efe9dc]'}`}>
          <span className={`h-[5px] w-1/2 ${i === 0 ? 'bg-[#efe9dc]' : 'bg-[#141414]'}`} />
          <span className={`h-[3px] w-3/4 ${i === 0 ? 'bg-[#efe9dc]/50' : 'bg-[#141414]/30'}`} />
          <span className={`mt-auto h-1/2 w-full ${i === 0 ? 'bg-[#2c3f42]' : 'bg-[#d9d1bf]'}`} />
        </div>
      ))}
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
          <span className="text-[13px] text-muted">
            {d.format}
            {d.size !== '—' && ` · ${d.size}`}
          </span>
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
                <p className="text-[15px] leading-[1.5]">{version.note}</p>
              </div>
            </motion.div>
          </AnimatePresence>
        </section>

        {/* Actions */}
        {d.status === 'awaiting' && latest && (
          <section className="flex flex-col gap-4 rounded-[6px] border border-[var(--line-strong)] p-5">
            <span className="lab !text-gold">Your review</span>
            <AnimatePresence mode="wait" initial={false}>
              {mode === 'idle' ? (
                <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-wrap gap-2">
                  <button className="btn btn-gold" onClick={() => dispatch({ type: 'approve', id: d.id })}>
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

        <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-5">
          <button className="btn btn-line self-start" disabled title="Downloads are switched off in this demo">
            <Icon name="download" size={16} /> Download v{v}
          </button>
          <span className="text-[12px] text-muted">Downloads are switched off in this demo. In the live workspace every version stays available here.</span>
        </div>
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
                    <span className="font-display text-[18px] font-bold leading-[1.1] tracking-[-0.03em] transition-colors group-hover:text-gold">{d.title}</span>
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
