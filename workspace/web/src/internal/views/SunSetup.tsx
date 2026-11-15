import { useState } from 'react';
import { MissionLog, PHASES, PHASE_NOTE, SERVICE_LABEL, SunMark, type SunData } from '../../components/Sun';
import { ErrorNote, Field, Loading, patch, post, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { Select } from '../../components/Select';

type Milestone = { id: string; title: string; dueOn: string; completedAt: string | null; ray?: number | null; service?: string | null; deliverableId?: string | null };
type Deliverable = { id: string; title: string; status: string };

const SERVICES = Object.keys(SERVICE_LABEL);

/**
 * Plan a client's sun: when the contract was signed (the core), which core services they bought (longer rays),
 * and which milestone, service and deliverable sit on each of the twelve rays.
 */
export default function SunSetup({ projectId, milestones, contractSignedOn, coreServices, reloadProject }: {
  projectId: string;
  milestones: Milestone[];
  contractSignedOn: string | null;
  coreServices: string[];
  reloadProject: () => Promise<void>;
}) {
  const { can } = useInternal();
  const editable = can('manage:milestone') && can('update:project');
  const sun = useLoad<SunData>(`/workspace/projects/${projectId}/sun`);
  const deliverables = useLoad<Deliverable[]>(`/workspace/deliverables?projectId=${projectId}`);
  const { act, busy } = useAct();
  const [contract, setContract] = useState(contractSignedOn?.slice(0, 10) ?? '');
  const [adding, setAdding] = useState<{ ray: number; title: string; dueOn: string } | null>(null);

  const refresh = async () => {
    await Promise.all([reloadProject(), sun.reload()]);
  };
  const onRay = (n: number) => milestones.find((m) => m.ray === n);
  const setMilestone = (id: string, body: Record<string, unknown>, ok: string) => act(() => patch(`/workspace/projects/milestones/${id}`, body), ok, refresh);

  const assign = async (n: number, milestoneId: string) => {
    const current = onRay(n);
    if (current && current.id !== milestoneId) await patch(`/workspace/projects/milestones/${current.id}`, { ray: null });
    if (milestoneId) await setMilestone(milestoneId, { ray: n }, `Ray ${n} planned.`);
    else if (current) await setMilestone(current.id, { ray: null }, `Ray ${n} cleared.`);
  };

  const toggleService = (s: string) => {
    const next = coreServices.includes(s) ? coreServices.filter((x) => x !== s) : [...coreServices, s];
    void act(() => patch(`/workspace/projects/${projectId}`, { coreServices: next }), 'Core services updated.', refresh);
  };

  if (sun.loading && !sun.data) return <Loading what="Lighting the sun" />;
  if (sun.error || !sun.data) return <ErrorNote message={sun.error ?? 'Could not load the sun.'} retry={sun.reload} />;

  return (
    <div className="flex flex-col gap-8">
      <section className="grid items-center gap-8 border-y border-[var(--line)] py-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="sun-stage" style={{ ['--sun-light' as string]: String(0.05 + 0.2 * (sun.data.raysLit / 12)) }}>
          <SunMark sun={sun.data} size={240} labels />
        </div>
        <MissionLog sun={sun.data} />
      </section>

      {editable && (
        <section className="grid gap-6 md:grid-cols-2">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => patch(`/workspace/projects/${projectId}`, { contractSignedOn: contract || null }), contract ? 'Contract date saved. The core is lit.' : 'Contract date cleared.', refresh); }}>
            <div className="flex-1"><Field label="Contract signed" hint="The core lights from this day."><input className="field" type="date" value={contract} onChange={(e) => setContract(e.target.value)} /></Field></div>
            <button className="btn btn-line" disabled={busy}>Save</button>
          </form>
          <div>
            <span className="lab mb-2 block">Core services (drawn as longer rays)</span>
            <div className="flex flex-wrap gap-2">
              {SERVICES.map((s) => (
                <button key={s} type="button" aria-pressed={coreServices.includes(s)} className="chip" disabled={busy} onClick={() => toggleService(s)}>{SERVICE_LABEL[s]}</button>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="grid gap-px border border-[var(--line)] bg-[var(--line)] xl:grid-cols-2">
        {PHASES.map((phase, p) => (
          <div key={phase} className="bg-ink p-4">
            <h3 className="mb-2 flex items-baseline justify-between"><span className="font-display text-[24px] leading-none">{phase}</span><span className="lab !text-[10px]">{PHASE_NOTE[phase]}</span></h3>
            {[1, 2, 3].map((k) => {
              const n = p * 3 + k;
              const m = onRay(n);
              const ray = sun.data!.rays.find((r) => r.ray === n);
              return (
                <div key={n} className="grid gap-2 border-t border-[var(--line)] py-3 md:grid-cols-[64px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.4fr)] md:items-center">
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
                    <span className={`mr-2 inline-block h-[9px] w-[9px] align-middle ${ray?.lit ? 'bg-gold' : 'border border-[rgba(244,241,232,.35)]'}`} />Ray {String(n).padStart(2, '0')}
                  </span>
                  {editable ? (
                    <>
                      <Select className="field !min-h-[36px] text-[13px]" aria-label={`Ray ${n} milestone`} value={m?.id ?? ''} disabled={busy} onChange={(e) => {
                        if (e.target.value === '__new') setAdding({ ray: n, title: '', dueOn: '' });
                        else void assign(n, e.target.value);
                      }}>
                        <option value="">Not planned</option>
                        {milestones.filter((x) => x.ray == null || x.id === m?.id).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                        <option value="__new">+ New milestone…</option>
                      </Select>
                      <Select className="field !min-h-[36px] text-[13px]" aria-label={`Ray ${n} service`} value={m?.service ?? ''} disabled={busy || !m} onChange={(e) => m && void setMilestone(m.id, { service: e.target.value || null }, 'Service set.')}>
                        <option value="">No service</option>
                        {SERVICES.map((s) => <option key={s} value={s}>{SERVICE_LABEL[s]}</option>)}
                      </Select>
                      <Select className="field !min-h-[36px] text-[13px]" aria-label={`Ray ${n} deliverable`} value={m?.deliverableId ?? ''} disabled={busy || !m} onChange={(e) => m && void setMilestone(m.id, { deliverableId: e.target.value || null }, e.target.value ? 'This ray now lights when that deliverable is approved.' : 'Deliverable unlinked; the ray lights when the milestone is complete.')}>
                        <option value="">Lights when milestone is done</option>
                        {(deliverables.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.title} ({d.status})</option>)}
                      </Select>
                    </>
                  ) : (
                    <span className="text-[14px] md:col-span-3">{m?.title ?? 'Not planned'}</span>
                  )}
                  {adding?.ray === n && (
                    <form className="flex gap-2 md:col-span-4" onSubmit={(e) => { e.preventDefault(); void act(() => post(`/workspace/projects/${projectId}/milestones`, { title: adding.title.trim(), dueOn: adding.dueOn, ray: n }), `Ray ${n} planned.`, async () => { setAdding(null); await refresh(); }); }}>
                      <input className="field !min-h-[36px] text-[13px]" placeholder="Milestone" required value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} />
                      <input className="field !min-h-[36px] w-[160px] text-[13px]" type="date" required value={adding.dueOn} onChange={(e) => setAdding({ ...adding, dueOn: e.target.value })} />
                      <button className="btn btn-line !min-h-[36px]" disabled={busy}>Add</button>
                      <button type="button" className="btn btn-ghost !min-h-[36px]" onClick={() => setAdding(null)}>Cancel</button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </section>
    </div>
  );
}
