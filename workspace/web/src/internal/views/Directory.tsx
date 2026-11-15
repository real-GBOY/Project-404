import { useMemo, useState } from 'react';
import { AuricMark, Empty, PageHead } from '../../components/ui';
import { ErrorNote, Loading, shortDate, useLoad } from '../kit';
import { useInternal } from '../context';

type Row = {
  id: string; clientOrganizationId: string; clientName: string; projectId: string; projectName: string;
  status: string; progressPct: number; dueOn: string | null; openRequests: number; awaitingReview: number;
  missionNo: number | null; raysLit: number; raysTotal: number; coreLit: boolean; sunComplete: boolean;
};

const mission = (r: Row) => `MISSION ${String(r.missionNo ?? 0).padStart(3, '0')} — ${r.projectName.toUpperCase()}`;

/**
 * Mission Control. The AURIC sun sits at the centre; every client orbits it on a hairline ring. A filled dot
 * is a completed sun, an open ring is a project in progress. Below, every project's Mission Log.
 */
export default function Directory() {
  const { enter } = useInternal();
  const { data, error, loading, reload } = useLoad<Row[]>('/workspace/directory');
  const [hover, setHover] = useState<Row | null>(null);

  const clients = useMemo(() => {
    const map = new Map<string, { id: string; name: string; rows: Row[] }>();
    for (const r of data ?? []) {
      const c = map.get(r.clientOrganizationId) ?? { id: r.clientOrganizationId, name: r.clientName, rows: [] };
      c.rows.push(r);
      map.set(r.clientOrganizationId, c);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  if (loading && !data) return <Loading what="Loading Mission Control" />;
  if (error && !data) return <ErrorNote message={error} retry={reload} />;
  const rows = data ?? [];
  const lit = rows.filter((r) => r.sunComplete).length;
  const size = 560;
  const c = size / 2;
  const ringGap = Math.min(52, (c - 92) / Math.max(1, clients.length));

  return (
    <>
      <PageHead eyebrow="Mission Control" title={<>Every client, orbiting <em className="text-gold">one sun</em>.</>} />
      {rows.length === 0 ? <Empty>No missions yet. Create a client, then a project inside it.</Empty> : (
        <>
          <section className="mb-8 grid items-center gap-8 border-y border-[var(--line)] py-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="relative mx-auto w-full max-w-[560px]">
              <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full" role="img" aria-label="Clients orbiting the AURIC sun">
                <defs>
                  <radialGradient id="dotlight">
                    <stop offset="0%" stopColor="#E6B545" stopOpacity="0.5" />
                    <stop offset="100%" stopColor="#DCA733" stopOpacity="0" />
                  </radialGradient>
                </defs>
                {clients.map((cl, i) => {
                  const r = 92 + ringGap * (i + 0.6);
                  return (
                    <g key={cl.id}>
                      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={0.8} />
                      <text x={c} y={c - r - 6} textAnchor="middle" className="fill-[var(--muted)] font-mono" style={{ fontSize: 10, letterSpacing: '0.12em' }}>
                        {cl.name.toUpperCase()}
                      </text>
                      {cl.rows.map((row, k) => {
                        const angle = ((k + 0.5) / cl.rows.length) * Math.PI * 2 + i * 0.7 + Math.PI / 5;
                        const x = c + r * Math.cos(angle);
                        const y = c + r * Math.sin(angle);
                        const on = hover?.id === row.id;
                        return (
                          <g key={row.id} className="cursor-pointer" onMouseEnter={() => setHover(row)} onFocus={() => setHover(row)} onClick={() => void enter(row.clientOrganizationId, `#/work/projects/${row.projectId}`)} tabIndex={0} role="button" aria-label={`${mission(row)}, ${row.raysLit} of 12 rays lit`}>
                            <circle cx={x} cy={y} r={16} fill="transparent" />
                            {row.sunComplete && <circle cx={x} cy={y} r={15} fill="url(#dotlight)" />}
                            <circle cx={x} cy={y} r={row.sunComplete ? 6.5 : 6} fill={row.sunComplete ? 'var(--gold)' : 'var(--ink)'} stroke={row.sunComplete ? 'var(--gold)' : on ? 'var(--gold)' : 'var(--cream)'} strokeWidth={1.2} />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </svg>
              {/* AURIC's own sun, lighting the system: warmer the more client suns are lit */}
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-gold">
                <div className="sun-stage grid h-[240px] w-[240px] place-items-center" style={{ ['--sun-light' as string]: String(0.26 + 0.14 * (rows.length ? lit / rows.length : 0)) }}>
                  <AuricMark size={110} />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-5 font-mono text-[12px] uppercase tracking-[0.08em]">
              <div className="grid grid-cols-3 border-y border-[var(--line)]">
                {[['Clients', clients.length], ['Missions', rows.length], ['Suns lit', lit]].map(([l, v]) => (
                  <div key={l} className="border-l border-[var(--line)] py-4 pl-4 first:border-l-0 first:pl-0">
                    <div className="text-muted">{l}</div>
                    <div className="mt-2 font-display text-[40px] normal-case leading-none tracking-normal text-cream">{v}</div>
                  </div>
                ))}
              </div>
              <div className="min-h-[120px]">
                {hover ? (
                  <>
                    <div className="mb-2 text-cream">[ {mission(hover)} ]</div>
                    <div className="text-muted">{hover.clientName} · {hover.status.replace(/-/g, ' ')} · {hover.raysLit}/12 rays · due {shortDate(hover.dueOn)}</div>
                    <Rays lit={hover.raysLit} total={hover.raysTotal} />
                  </>
                ) : (
                  <p className="normal-case tracking-normal text-[13.5px] text-copy">Point at a dot. A filled dot is a completed sun; an open ring is a mission in progress. Click to open it.</p>
                )}
              </div>
            </div>
          </section>

          <h2 className="h2 mb-4">Mission Logs</h2>
          <div className="grid border-l border-t border-[var(--line)] md:grid-cols-2 xl:grid-cols-3">
            {[...rows].sort((a, b) => (a.missionNo ?? 0) - (b.missionNo ?? 0)).map((r) => (
              <button key={r.id} onClick={() => void enter(r.clientOrganizationId, `#/work/projects/${r.projectId}`)} className="border-b border-r border-[var(--line)] bg-ink p-5 text-left font-mono text-[11.5px] uppercase tracking-[0.08em] transition-colors hover:bg-bg">
                <div className="mb-3 text-[12px] text-cream">[ {mission(r)} ]</div>
                <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-y-[6px]">
                  <dt className="text-muted">Client</dt><dd>{r.clientName}</dd>
                  <dt className="text-muted">Status</dt><dd className={r.sunComplete ? 'text-gold' : ''}>{r.sunComplete ? 'Sun complete' : r.status.replace(/-/g, ' ')}</dd>
                  <dt className="text-muted">Rays lit</dt><dd><span className="text-gold">{String(r.raysLit).padStart(2, '0')}</span> / 12{r.raysTotal < 12 ? ` (${r.raysTotal} planned)` : ''}</dd>
                  <dt className="text-muted">Open</dt><dd>{r.openRequests} {r.openRequests === 1 ? 'request' : 'requests'} · {r.awaitingReview} in review</dd>
                </dl>
                <Rays lit={r.raysLit} total={r.raysTotal} />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Twelve squares: lit, planned, unplanned. */
function Rays({ lit, total }: { lit: number; total: number }) {
  return (
    <div className="mt-4 grid grid-cols-12 gap-[3px]" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} className={`h-[6px] ${i < lit ? 'bg-gold' : i < Math.max(total, lit) ? 'border border-[rgba(244,241,232,.35)]' : 'border border-[var(--line)]'}`} />
      ))}
    </div>
  );
}
