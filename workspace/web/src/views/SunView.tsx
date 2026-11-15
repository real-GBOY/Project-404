import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Empty, PageHead } from '../components/ui';
import { MissionLog, RayTable, SunMark, type SunData } from '../components/Sun';

/** Load the suns of the signed-in client's projects. */
export function useSuns() {
  const [suns, setSuns] = useState<SunData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<SunData[]>('/workspace/suns')
      .then((s) => live && setSuns(s))
      .catch(() => live && setError('Could not load your suns.'));
    return () => {
      live = false;
    };
  }, []);
  return { suns, error };
}

/**
 * Sun View: every project as a sun. The core lit at contract, each ray lit when its delivery shipped. When all
 * twelve are lit the sun is complete and is handed over as a final asset.
 */
export default function SunView() {
  const { suns, error } = useSuns();
  const [focus, setFocus] = useState<string | null>(null);

  if (error) return <Empty>{error}</Empty>;
  if (!suns) return <p className="lab py-10" role="status">Lighting your suns…</p>;
  const ordered = [...suns].sort((a, b) => Number(a.complete) - Number(b.complete) || (a.missionNo ?? 0) - (b.missionNo ?? 0));
  const current = ordered.find((s) => s.projectId === focus) ?? ordered[0];

  return (
    <>
      <PageHead eyebrow="Sun View" title={<>Every project is a <em className="text-gold">sun</em>.</>} />
      {!current ? (
        <Empty>Your first sun lights the day your project begins.</Empty>
      ) : (
        <>
          {ordered.length > 1 && (
            <div role="tablist" aria-label="Missions" className="mb-6 flex flex-wrap gap-2">
              {ordered.map((s) => (
                <button key={s.projectId} role="tab" aria-selected={s.projectId === current.projectId} className="chip" onClick={() => setFocus(s.projectId)}>
                  {String(s.missionNo ?? 0).padStart(3, '0')} · {s.name}
                </button>
              ))}
            </div>
          )}

          <section key={current.projectId} className="mb-8 grid items-center gap-8 border-y border-[var(--line)] py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="flex flex-col items-center gap-4">
              <div className="sun-stage" style={{ ['--sun-light' as string]: String(0.05 + 0.2 * (current.raysLit / 12) + (current.coreLit ? 0.03 : 0)) }}>
                <SunMark sun={current} size={320} labels />
              </div>
              <div className="grid w-full max-w-[320px] grid-cols-4 text-center">
                {(['Dawn', 'Rise', 'Noon', 'Radiate'] as const).map((p) => {
                  const lit = current.rays.filter((r) => r.phase === p && r.lit).length;
                  return (
                    <div key={p} className="border-l border-[var(--line)] first:border-l-0">
                      <div className="font-display text-[19px] leading-none">{p}</div>
                      <div className="mt-1 font-mono text-[10.5px] tracking-[0.08em] text-muted">{lit}/3</div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-5">
              {current.complete && <p className="font-display text-[30px] leading-none text-gold">A new sun is lit.</p>}
              <MissionLog sun={current} />
              <p className="copy max-w-[52ch] !text-[14px]">
                Each ray lights when its delivery has actually shipped. When all twelve are lit, your sun is complete and becomes a final asset:
                a gold-foil print, an animated mark, or the cover of your case study.
              </p>
            </div>
          </section>

          <RayTable sun={current} />
        </>
      )}
    </>
  );
}
