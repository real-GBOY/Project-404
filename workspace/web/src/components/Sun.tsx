import { useId, type ReactNode } from 'react';

/*
 * The Client Sun. Every client project is a sun: the core lights the day the contract is signed, and twelve
 * rays are twelve milestones in four phases of three (Dawn, Rise, Noon, Radiate). A ray stays an outline
 * until its deliverable has shipped, then it lights. Longer rays mark the core services the client bought.
 * Rays ignite in four stepped frames (see `.ray-lit` in index.css).
 */

export type SunRay = {
  ray: number;
  phase: 'Dawn' | 'Rise' | 'Noon' | 'Radiate';
  milestoneId: string;
  title: string;
  service: string | null;
  long: boolean;
  lit: boolean;
  litAt: string | null;
  dueOn: string;
  deliverable: { id: string; title: string; status: string } | null;
};

export type SunData = {
  projectId: string;
  name: string;
  status: string;
  missionNo: number | null;
  missionLabel: string;
  coreLit: boolean;
  contractSignedOn: string | null;
  coreServices: string[];
  rays: SunRay[];
  raysLit: number;
  raysTotal: number;
  complete: boolean;
  lastDelivery: { ray: number; title: string; at: string | null } | null;
  nextStep: { ray: number; title: string; dueOn: string } | null;
};

export const PHASES = ['Dawn', 'Rise', 'Noon', 'Radiate'] as const;
export const PHASE_NOTE: Record<(typeof PHASES)[number], string> = { Dawn: 'Discover', Rise: 'Build', Noon: 'Launch', Radiate: 'Grow' };
export const SERVICE_LABEL: Record<string, string> = {
  media: 'Media', pr: 'PR', ai: 'AI', software: 'Software', design: 'Design', strategy: 'Strategy', content: 'Content',
};

const GOLD = 'var(--gold)';
const OUTLINE = 'rgba(244,241,232,.32)';

/**
 * The mark. `rays` may be fewer than twelve while a project is being planned; empty positions are drawn as
 * faint outlines so the twelve-ray structure always reads. `labels` adds the four phase names around it.
 */
export function SunMark({
  sun,
  size = 220,
  labels = false,
  animate = true,
}: {
  sun: Pick<SunData, 'rays' | 'coreLit'>;
  size?: number;
  labels?: boolean;
  animate?: boolean;
}) {
  const byRay = new Map(sun.rays.map((r) => [r.ray, r]));
  const c = 100;
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const litCount = sun.rays.filter((r) => r.lit).length;
  // Sunlight grows with the sun: a faint warmth once the core is lit, full light when all twelve rays are.
  const light = (sun.coreLit ? 0.22 : 0) + 0.78 * (litCount / 12);
  const complete = sun.coreLit && litCount === 12;
  return (
    <svg
      viewBox="0 0 200 200"
      width={size}
      height={size}
      overflow="visible"
      role="img"
      aria-label={`${litCount} of 12 rays lit`}
    >
      <defs>
        <radialGradient id={`halo${id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#E6B545" stopOpacity="0.55" />
          <stop offset="28%" stopColor="#DCA733" stopOpacity="0.22" />
          <stop offset="62%" stopColor="#DCA733" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#DCA733" stopOpacity="0" />
        </radialGradient>
        {/* A beam is brightest at the ray and fades into the dark */}
        <linearGradient id={`beam${id}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#E6B545" stopOpacity="0.38" />
          <stop offset="55%" stopColor="#DCA733" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#DCA733" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Sunlight: the halo, its strength set by how much of the sun is lit */}
      {light > 0 && (
        <g style={{ opacity: light }}>
          <g className={animate ? `sunlight${complete ? ' sunlight-full' : ''}` : undefined}>
            <circle cx={c} cy={c} r={complete ? 150 : 128} fill={`url(#halo${id})`} />
          </g>
        </g>
      )}

      {/* Light beams from every lit ray */}
      {Array.from({ length: 12 }, (_, i) => {
        const r = byRay.get(i + 1);
        if (!r?.lit) return null;
        const w = r.long ? 9 : 7;
        const top = c - 34 - (r.long ? 50 : 36);
        const reach = r.long ? 74 : 58;
        return (
          <polygon
            key={`beam${i}`}
            points={`${c - w / 2},${top + 2} ${c + w / 2},${top + 2} ${c + w * 1.9},${top - reach} ${c - w * 1.9},${top - reach}`}
            fill={`url(#beam${id})`}
            transform={`rotate(${i * 30} ${c} ${c})`}
            className={animate ? 'beam-lit' : undefined}
            style={animate ? { animationDelay: `${300 + i * 90}ms` } : undefined}
            aria-hidden="true"
          />
        );
      })}

      {labels && (
        <>
          <circle cx={c} cy={c} r={96} fill="none" stroke="var(--line)" strokeWidth={0.6} />
          {/* hairline quadrant ticks between phases */}
          {[0, 90, 180, 270].map((deg) => (
            <line key={deg} x1={c} y1={2} x2={c} y2={9} stroke="var(--line-strong)" strokeWidth={0.6} transform={`rotate(${deg + 345} ${c} ${c})`} />
          ))}
        </>
      )}
      {Array.from({ length: 12 }, (_, i) => {
        const n = i + 1;
        const r = byRay.get(n);
        const long = r?.long ?? false;
        const inner = 34;
        const len = long ? 50 : 36;
        const w = long ? 9 : 7;
        const deg = i * 30; // ray 1 at twelve o'clock, clockwise: Dawn, Rise, Noon, Radiate
        const lit = r?.lit ?? false;
        return (
          <rect
            key={n}
            x={c - w / 2}
            y={c - inner - len}
            width={w}
            height={len}
            rx={1}
            transform={`rotate(${deg} ${c} ${c})`}
            fill={lit ? GOLD : 'none'}
            stroke={lit ? GOLD : r ? OUTLINE : 'rgba(244,241,232,.12)'}
            strokeWidth={lit ? 0 : 1}
            strokeDasharray={r ? undefined : '2 2'}
            className={lit && animate ? 'ray-lit' : undefined}
            style={lit && animate ? { animationDelay: `${120 + i * 90}ms` } : undefined}
          >
            {r && <title>{`Ray ${n} · ${r.phase} · ${r.title}${r.lit ? ' · lit' : ''}`}</title>}
          </rect>
        );
      })}
      <circle
        cx={c}
        cy={c}
        r={22}
        fill={sun.coreLit ? GOLD : 'none'}
        stroke={sun.coreLit ? GOLD : OUTLINE}
        strokeWidth={sun.coreLit ? 0 : 1}
        className={sun.coreLit && animate ? 'core-lit' : undefined}
      />
    </svg>
  );
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (v?: string | null) => {
  if (!v) return '—';
  const [, m, d] = v.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}`;
};

/** The Mission Log: the format for the dashboard, case studies and reports. */
export function MissionLog({ sun, extra }: { sun: SunData; extra?: ReactNode }) {
  const rows: [string, ReactNode][] = [
    ['Status', sun.complete ? <span className="text-gold">Sun complete</span> : sun.status.replace(/-/g, ' ')],
    ['Core', sun.coreLit ? `Lit · contract ${short(sun.contractSignedOn)}` : 'Awaiting contract'],
    ['Rays lit', <span key="r"><span className="text-gold">{pad2(sun.raysLit)}</span> / 12</span>],
    ['Last delivery', sun.lastDelivery ? `Ray ${pad2(sun.lastDelivery.ray)} · ${sun.lastDelivery.title} · ${short(sun.lastDelivery.at)}` : '—'],
    ['Next', sun.nextStep ? `Ray ${pad2(sun.nextStep.ray)} · ${sun.nextStep.title} · due ${short(sun.nextStep.dueOn)}` : sun.complete ? 'Hand over the sun' : 'Plan the next ray'],
  ];
  return (
    <div className="font-mono text-[12px] uppercase tracking-[0.08em]">
      <div className="mb-3 text-[12.5px] text-cream">[ {sun.missionLabel} ]</div>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] border-t border-[var(--line)]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="border-b border-[var(--line)] py-[9px] text-muted">{k}</dt>
            <dd className="border-b border-[var(--line)] py-[9px] text-cream">{v}</dd>
          </div>
        ))}
      </dl>
      {sun.coreServices.length > 0 && (
        <p className="mt-3 text-muted">Core services · {sun.coreServices.map((s) => SERVICE_LABEL[s] ?? s).join(' · ')}</p>
      )}
      {extra}
    </div>
  );
}

/** The twelve rays, phase by phase. */
export function RayTable({ sun }: { sun: SunData }) {
  const byRay = new Map(sun.rays.map((r) => [r.ray, r]));
  return (
    <div className="grid gap-px overflow-hidden border border-[var(--line)] bg-[var(--line)] md:grid-cols-2 xl:grid-cols-4">
      {PHASES.map((phase, p) => (
        <section key={phase} className="bg-ink p-4">
          <h3 className="mb-3 flex items-baseline justify-between">
            <span className="font-display text-[24px] leading-none">{phase}</span>
            <span className="lab !text-[10px]">{PHASE_NOTE[phase]}</span>
          </h3>
          <ol className="flex flex-col">
            {[1, 2, 3].map((k) => {
              const n = p * 3 + k;
              const r = byRay.get(n);
              return (
                <li key={n} className="flex items-start gap-3 border-t border-[var(--line)] py-[10px]">
                  <span className={`mt-[3px] block h-[10px] w-[10px] shrink-0 ${r?.lit ? 'bg-gold' : 'border border-[rgba(244,241,232,.35)]'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14px] leading-[1.35] ${r ? 'text-cream' : 'text-muted'}`}>{r?.title ?? 'Not planned yet'}</span>
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
                      Ray {pad2(n)}
                      {r?.service ? ` · ${SERVICE_LABEL[r.service] ?? r.service}` : ''}
                      {r ? (r.lit ? ` · lit ${short(r.litAt)}` : ` · due ${short(r.dueOn)}`) : ''}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
