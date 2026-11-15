import { useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { CountUp, RiseItem, Stagger } from '../../components/motion/Motion';

const TYPE_ICON: Record<string, string> = { revision: 'deliverables', new_task: 'plus', extra_service: 'sun', support: 'support' };
import { ErrorNote, Field, Loading, label, post, shortDate, StatusPill, useAct, useLoad } from '../kit';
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

export default function WorkRequests({ id }: { id?: string }) {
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
        {(['open', 'closed'] as const).map((f) => <button key={f} role="tab" aria-selected={filter === f} className="chip capitalize" onClick={() => setFilter(f)}>{f}</button>)}
      </div>
      {list.loading && !list.data ? <Loading what="Loading requests" /> : list.error && !list.data ? <ErrorNote message={list.error} retry={list.reload} /> : rows.length === 0 ? <Empty>Nothing {filter} right now.</Empty> : (
        <div className={`grid gap-3 ${filter === 'open' ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'}`}>
          {(filter === 'open' ? OPEN : ['done', 'declined', 'cancelled']).map((stage) => {
            const items = rows.filter((r) => r.status === stage);
            return (
              <section key={stage} className="rounded-[8px] border border-[var(--line)] bg-bg p-3">
                <header className="mb-3 flex items-center justify-between px-1">
                  <span className="lab">{label(stage)}</span>
                  <CountUp value={items.length} className="font-display text-[18px] font-bold tracking-[-0.04em]" />
                </header>
                <Stagger as="ol" className="flex flex-col gap-2" step={0.05}>
                  {items.map((r) => {
                    const needs = r.approvalState === 'pending';
                    return (
                      <RiseItem as="li" key={r.id}>
                        <a href={`#/work/requests/${r.id}`} className={`group flex flex-col gap-3 rounded-[8px] border p-4 transition-colors ${needs ? 'border-gold bg-[rgba(220,167,51,.06)]' : 'border-[var(--line)] bg-ink hover:border-[var(--line-strong)]'}`}>
                          <span className="flex items-center justify-between gap-2">
                            <span className={`grid h-8 w-8 place-items-center rounded-full ${needs ? 'bg-gold text-[#141414]' : 'border border-[var(--line-strong)] text-muted'}`}>
                              <Icon name={TYPE_ICON[r.type] ?? 'requests'} size={14} />
                            </span>
                            {needs && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-gold">Approve scope</span>}
                            {(r.priority === 'high' || r.priority === 'urgent') && !needs && <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-gold">{r.priority}</span>}
                          </span>
                          <span className="text-[14.5px] font-medium leading-[1.35] transition-colors group-hover:text-gold">{r.title}</span>
                          <span className="flex items-center justify-between gap-2 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
                            <span className="truncate">{pname.get(r.projectId) ?? 'Project'}</span>
                            <span>{shortDate(r.createdAt)}</span>
                          </span>
                        </a>
                      </RiseItem>
                    );
                  })}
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
