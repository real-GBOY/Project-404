import { AnimatePresence, motion } from 'framer-motion';
import { useRef, useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { CountUp, RiseItem, Stagger } from '../../components/motion/Motion';

const TYPE_ICON: Record<string, string> = { revision: 'deliverables', new_task: 'plus', extra_service: 'sun', support: 'support' };
import { ErrorNote, Field, Loading, label, post, shortDate, StatusPill, useAct, useLoad, useToast } from '../kit';
import { useInternal } from '../context';
import { Select } from '../../components/Select';

type Req = {
  id: string; projectId: string; type: string; title: string; details: string; priority: string; status: string;
  scopeImpact: string; approvalState: string; approvalNote: string | null; approvedBy: string | null; ownerUserId: string | null;
  requestedBy: string; createdAt: string; preferredOn: string | null;
  events?: { eventType: string; actorId: string; note: string | null; toStatus: string | null; createdAt: string }[];
};
type Project = { id: string; name: string };
type OrgMember = { userId: string; displayName: string; kind: string };

const NEXT: Record<string, string[]> = {
  submitted: ['in_review'],
  in_review: ['awaiting_client', 'in_progress', 'done'],
  awaiting_client: ['in_review', 'in_progress'],
  in_progress: ['in_review', 'awaiting_client', 'done'],
};
const OPEN = ['submitted', 'in_review', 'awaiting_client', 'in_progress'];

/** Can this request move to `to`? Returns null when it can, or the reason it cannot. */
function blockReason(r: Req, to: string): string | null {
  if (to === r.status) return null;
  if (!(NEXT[r.status] ?? []).includes(to)) return `A request that is ${label(r.status).toLowerCase()} cannot move to ${label(to).toLowerCase()}.`;
  const gated = r.approvalState !== 'approved' && r.approvalState !== 'not_required';
  if (gated && (to === 'in_progress' || to === 'done')) return 'Out-of-scope work needs approval before it can start. A project manager approves it from the request.';
  return null;
}

type Drag = { req: Req; x: number; y: number; dx: number; dy: number; w: number; startX: number; startY: number; moving: boolean };

function CardBody({ r, project }: { r: Req; project: string }) {
  const needs = r.approvalState === 'pending';
  return (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className={`grid h-8 w-8 place-items-center rounded-full ${needs ? 'bg-gold text-[#141414]' : 'border border-[var(--line-strong)] text-muted'}`}>
          <Icon name={TYPE_ICON[r.type] ?? 'requests'} size={14} />
        </span>
        {needs && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-gold">Approve scope</span>}
        {(r.priority === 'high' || r.priority === 'urgent') && !needs && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-gold">{r.priority}</span>}
      </span>
      <span className="text-[14.5px] font-medium leading-[1.35] transition-colors group-hover:text-gold">{r.title}</span>
      <span className="flex items-center justify-between gap-2 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
        <span className="truncate">{project}</span>
        <span>{shortDate(r.createdAt)}</span>
      </span>
    </>
  );
}

/**
 * The open board, with drag and drop. Pick a card up and drop it on another stage: the move shows at once and is
 * saved through the same rules as the buttons (allowed transitions, the approval gate). While dragging, stages you
 * may drop on light up, stages you may not dim, and a "Done" target rises at the bottom. Pointer events, so it works
 * with a mouse, a pen or a finger. From the keyboard: focus a card and press Alt + Right or Alt + Left.
 */
function Board({ rows, pname, reload, canMove }: { rows: Req[]; pname: Map<string, string>; reload: () => Promise<void>; canMove: boolean }) {
  const toast = useToast();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, string>>({});
  const suppressClick = useRef(false);

  const shown = rows.map((r) => ({ ...r, status: pending[r.id] ?? r.status }));

  const move = async (r: Req, to: string) => {
    if (to === r.status) return;
    const reason = blockReason(r, to);
    if (reason) {
      toast(reason);
      return;
    }
    setPending((p) => ({ ...p, [r.id]: to }));
    try {
      await post(`/workspace/requests/${r.id}/status`, { status: to });
      toast(`Moved to ${label(to).toLowerCase()}.`);
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not move it.');
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[r.id];
        return next;
      });
    }
  };

  const stageAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-stage]') as HTMLElement | null)?.dataset.stage ?? null;

  const onDown = (e: React.PointerEvent<HTMLAnchorElement>, r: Req) => {
    if (!canMove || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ req: r, x: e.clientX, y: e.clientY, dx: e.clientX - rect.left, dy: e.clientY - rect.top, w: rect.width, startX: e.clientX, startY: e.clientY, moving: false });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const moving = drag.moving || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moving });
    if (moving) setOver(stageAt(e.clientX, e.clientY));
  };
  const onUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const target = drag.moving ? stageAt(e.clientX, e.clientY) : null;
    suppressClick.current = drag.moving;
    const r = drag.req;
    setDrag(null);
    setOver(null);
    if (target && target !== r.status) void move(r, target);
  };
  const cancel = () => {
    setDrag(null);
    setOver(null);
  };

  const onKey = (e: React.KeyboardEvent, r: Req) => {
    if (!canMove || !e.altKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const order = [...OPEN, 'done'];
    const i = order.indexOf(r.status) + (e.key === 'ArrowRight' ? 1 : -1);
    if (i >= 0 && i < order.length) void move(r, order[i]!);
  };

  const dragging = drag?.moving ? drag.req : null;
  const zone = (stage: string) => {
    if (!dragging) return 'border-[var(--line)]';
    if (stage === dragging.status) return 'border-[var(--line-strong)]';
    if (blockReason(dragging, stage)) return 'border-[var(--line)] opacity-40';
    return over === stage ? 'border-gold bg-[rgba(220,167,51,.1)]' : 'border-dashed border-gold/60';
  };

  return (
    <div className="relative">
      {canMove && (
        <p className="mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
          <Icon name="arrow" size={13} /> Drag a card to move it
        </p>
      )}
      <div className={`grid gap-3 md:grid-cols-2 xl:grid-cols-4 ${dragging ? 'select-none' : ''}`}>
        {OPEN.map((stage) => {
          const items = shown.filter((r) => r.status === stage);
          return (
            <section key={stage} data-stage={stage} className={`rounded-[8px] border bg-bg p-3 transition-colors ${zone(stage)}`}>
              <header className="mb-3 flex items-center justify-between px-1">
                <span className="lab">{label(stage)}</span>
                <CountUp value={items.length} className="font-display text-[18px] font-bold tracking-[-0.04em]" />
              </header>
              <Stagger as="ol" className="flex min-h-[80px] flex-col gap-2" step={0.05}>
                {items.map((r) => {
                  const original = rows.find((x) => x.id === r.id)!;
                  const needs = r.approvalState === 'pending';
                  const lifted = dragging?.id === r.id;
                  return (
                    <RiseItem as="li" key={r.id}>
                      <a
                        href={`#/work/requests/${r.id}`}
                        onPointerDown={(e) => onDown(e, original)}
                        onPointerMove={onMove}
                        onPointerUp={onUp}
                        onPointerCancel={cancel}
                        onClick={(e) => {
                          if (suppressClick.current) {
                            e.preventDefault();
                            suppressClick.current = false;
                          }
                        }}
                        onKeyDown={(e) => onKey(e, original)}
                        draggable={false}
                        aria-roledescription={canMove ? 'Draggable request' : undefined}
                        aria-keyshortcuts={canMove ? 'Alt+ArrowRight Alt+ArrowLeft' : undefined}
                        className={`group flex touch-none flex-col gap-3 rounded-[8px] border p-4 transition-[opacity,border-color] ${canMove ? 'cursor-grab active:cursor-grabbing' : ''} ${lifted ? 'opacity-30' : ''} ${pending[r.id] ? 'animate-pulse' : ''} ${needs ? 'border-gold bg-[rgba(220,167,51,.06)]' : 'border-[var(--line)] bg-ink hover:border-[var(--line-strong)]'}`}
                      >
                        <CardBody r={r} project={pname.get(r.projectId) ?? 'Project'} />
                      </a>
                    </RiseItem>
                  );
                })}
                {items.length === 0 && (
                  <li className="rounded-[8px] border border-dashed border-[var(--line)] py-6 text-center font-mono text-[11px] uppercase tracking-[0.1em] text-muted">{dragging ? 'Drop here' : 'Empty'}</li>
                )}
              </Stagger>
            </section>
          );
        })}
      </div>

      {/* A "Done" target rises while a card is in the air */}
      <AnimatePresence>
        {dragging && (
          <motion.div
            data-stage="done"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className={`fixed bottom-6 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-3 rounded-full border px-6 py-4 font-mono text-[12px] uppercase tracking-[0.12em] ${blockReason(dragging, 'done') ? 'border-[var(--line)] bg-surface text-muted opacity-50' : over === 'done' ? 'border-gold bg-gold text-[#141414]' : 'border-gold bg-surface text-gold'}`}
          >
            <Icon name="check" size={16} /> Drop to mark done
          </motion.div>
        )}
      </AnimatePresence>

      {/* The card in the air, following the pointer */}
      {dragging && drag && (
        <div className="pointer-events-none fixed z-[100]" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}>
          <div className="flex rotate-[2deg] scale-[1.03] flex-col gap-3 rounded-[8px] border border-gold bg-surface p-4">
            <CardBody r={dragging} project={pname.get(dragging.projectId) ?? 'Project'} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function WorkRequests({ id }: { id?: string }) {
  const { can } = useInternal();
  const [filter, setFilter] = useState<'open' | 'closed'>('open');
  const list = useLoad<Req[]>('/workspace/requests');
  const projects = useLoad<Project[]>('/workspace/projects');
  const pname = new Map((projects.data ?? []).map((p) => [p.id, p.name]));
  const rows = (list.data ?? []).filter((r) => (filter === 'open') === OPEN.includes(r.status));
  const open = (list.data ?? []).find((r) => r.id === id);

  return (
    <>
      <PageHead eyebrow="From the client" title="Requests" />
      <div className="mb-5 flex gap-2" role="tablist">
        {(['open', 'closed'] as const).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className="chip capitalize" onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </div>
      {list.loading && !list.data ? (
        <Loading what="Loading requests" />
      ) : list.error && !list.data ? (
        <ErrorNote message={list.error} retry={list.reload} />
      ) : rows.length === 0 ? (
        <Empty>Nothing {filter} right now.</Empty>
      ) : filter === 'open' ? (
        <Board rows={rows} pname={pname} reload={list.reload} canMove={can('update:request')} />
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          {['done', 'declined', 'cancelled'].map((stage) => {
            const items = rows.filter((r) => r.status === stage);
            return (
              <section key={stage} className="rounded-[8px] border border-[var(--line)] bg-bg p-3">
                <header className="mb-3 flex items-center justify-between px-1">
                  <span className="lab">{label(stage)}</span>
                  <CountUp value={items.length} className="font-display text-[18px] font-bold tracking-[-0.04em]" />
                </header>
                <Stagger as="ol" className="flex flex-col gap-2" step={0.05}>
                  {items.map((r) => (
                    <RiseItem as="li" key={r.id}>
                      <a href={`#/work/requests/${r.id}`} className="group flex flex-col gap-3 rounded-[8px] border border-[var(--line)] bg-ink p-4 opacity-80 transition-colors hover:border-[var(--line-strong)]">
                        <CardBody r={r} project={pname.get(r.projectId) ?? 'Project'} />
                      </a>
                    </RiseItem>
                  ))}
                  {items.length === 0 && <li className="rounded-[8px] border border-dashed border-[var(--line)] py-6 text-center font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Empty</li>}
                </Stagger>
              </section>
            );
          })}
        </div>
      )}
      <Sheet open={!!id} onClose={() => { window.location.hash = '/work/requests'; }} label="Request">
        {id && open ? <Detail r={open} project={pname.get(open.projectId) ?? 'Project'} reload={list.reload} /> : id ? <Loading /> : null}
      </Sheet>
    </>
  );
}

function Detail({ r, project, reload }: { r: Req; project: string; reload: () => Promise<void> }) {
  const { can } = useInternal();
  const { act, busy } = useAct();
  const full = useLoad<Req>(`/workspace/requests/${r.id}`);
  const people = useLoad<OrgMember[]>(can('manage_team:project') ? '/workspace/members' : null);
  const [note, setNote] = useState('');
  const d = full.data ?? r;
  const done = async () => { setNote(''); await Promise.all([reload(), full.reload()]); };
  const run = (path: string, body: unknown, ok: string) => act(() => post(`/workspace/requests/${r.id}/${path}`, body), ok, done);
  const gated = d.approvalState !== 'approved' && d.approvalState !== 'not_required';
  const canTriage = can('review:request') && OPEN.includes(d.status) && d.status !== 'in_progress' && (d.approvalState === 'pending' || d.approvalState === 'not_required');

  return (
    <>
      <SheetHead eyebrow={`${project} · ${label(d.type)}`} title={d.title} onClose={() => { window.location.hash = '/work/requests'; }} />
      <div className="flex flex-col gap-7 px-5 py-6 md:px-7">
        <div className="flex flex-wrap items-center gap-3"><StatusPill value={d.status} /><span className="text-[13px] text-muted">Scope: {label(d.scopeImpact)} · Approval: {label(d.approvalState)}</span></div>
        <p className="whitespace-pre-wrap text-[15px] leading-[1.55] text-copy">{d.details || 'No details given.'}</p>

        {can('review:request') && OPEN.includes(d.status) && (
          <section className="flex flex-col gap-4 rounded-[6px] border border-[var(--line-strong)] p-5">
            <span className="lab !text-gold">Scope and approval</span>
            <Field label="Note (recorded with the decision)"><textarea className="field min-h-[70px]" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            {canTriage && (
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-line" disabled={busy} onClick={() => void run('triage', { scopeImpact: 'none', ...(note.trim() ? { note: note.trim() } : {}) }, 'Marked as within scope.')}>Within scope</button>
                <button className="btn btn-line" disabled={busy} onClick={() => void run('triage', { scopeImpact: 'confirmed', ...(note.trim() ? { note: note.trim() } : {}) }, 'Marked as out of scope. It now needs approval.')}>Out of scope</button>
              </div>
            )}
            {d.approvalState === 'pending' && (
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-gold" disabled={busy} onClick={() => void run('decision', { decision: 'approved', ...(note.trim() ? { note: note.trim() } : {}) }, 'Approved. Work can start.')}>Approve the work</button>
                <button className="btn btn-line" disabled={busy} onClick={() => void run('decision', { decision: 'declined', ...(note.trim() ? { note: note.trim() } : {}) }, 'Declined.')}>Decline</button>
              </div>
            )}
            {d.approvalState === 'approved' && <p className="text-[13.5px] text-ok">Approved{d.approvalNote ? `: ${d.approvalNote}` : '.'}</p>}
          </section>
        )}

        {can('update:request') && OPEN.includes(d.status) && (
          <section className="flex flex-col gap-3">
            <h3 className="lab">Move it along</h3>
            <div className="flex flex-wrap gap-2">
              {(NEXT[d.status] ?? []).map((s) => {
                const blocked = gated && (s === 'in_progress' || s === 'done');
                return <button key={s} className="btn btn-line" disabled={busy || blocked} title={blocked ? 'Out-of-scope work needs approval first.' : undefined} onClick={() => void run('status', { status: s, ...(note.trim() ? { note: note.trim() } : {}) }, `Moved to ${label(s).toLowerCase()}.`)}>{label(s)}</button>;
              })}
            </div>
            {gated && <p className="text-[12.5px] text-gold">Work cannot start until the scope decision is approved.</p>}
            <Field label="Owner">
              <Select className="field" value={d.ownerUserId ?? ''} disabled={busy} onChange={(e) => void run('assign', { ownerUserId: e.target.value || null }, 'Owner updated.')}>
                <option value="">Unassigned</option>
                {(people.data ?? []).filter((m) => m.kind === 'staff').map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
              </Select>
            </Field>
          </section>
        )}

        <section>
          <h3 className="lab mb-3">History</h3>
          {full.loading && !full.data ? <Loading /> : (
            <ol>{(full.data?.events ?? []).map((e, i) => (
              <li key={i} className="flex gap-4 border-t border-[var(--line)] py-3 text-[14px]"><span className="w-[60px] shrink-0 text-muted">{shortDate(e.createdAt)}</span><span className="text-copy">{label(e.eventType)}{e.toStatus ? ` → ${label(e.toStatus)}` : ''}{e.note ? `: ${e.note}` : ''}</span></li>
            ))}</ol>
          )}
        </section>
      </div>
    </>
  );
}
