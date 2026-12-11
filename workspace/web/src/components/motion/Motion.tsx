import { motion, type Variants } from 'framer-motion';
import { useEffect, useRef, type ReactNode } from 'react';
import { gsap, prefersReducedMotion } from '../../lib/gsap';
import { AuricMark } from '../ui';

// The website's easing (also exported by ui.tsx); defined here so the two modules never wait on each other.
const EASE = [0.22, 1, 0.36, 1] as const;

/*
 * The AURIC website's motion, for the workspace: the same easing, the same rise-into-view, headlines sliding up
 * from behind a mask, labels decoding like a terminal, numbers scrambling before they land, and the gold-and-ink
 * curtain with the sun. Everything is off for people who reduce motion.
 */

export const rise: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE } },
};
export const lineUp: Variants = {
  hidden: { y: '150%' },
  visible: { y: '0%', transition: { duration: 0.85, ease: EASE } },
};
export const stagger = (step = 0.07, delay = 0): Variants => ({
  hidden: {},
  visible: { transition: { staggerChildren: step, delayChildren: delay } },
});

/** Children rise into place one after another (wrap items in <RiseItem>). */
export function Stagger({ children, className = '', step = 0.06, as = 'div' }: { children: ReactNode; className?: string; step?: number; as?: 'div' | 'ul' | 'ol' | 'section' }) {
  const Tag = motion[as];
  return (
    <Tag className={className} initial="hidden" animate="visible" variants={stagger(step, 0.05)}>
      {children}
    </Tag>
  );
}
export function RiseItem({ children, className = '', as = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'li' | 'section' }) {
  const Tag = motion[as];
  return (
    <Tag className={className} variants={rise}>
      {children}
    </Tag>
  );
}

/** A headline whose lines slide up from behind a mask, as on the website's heroes. */
export function TitleReveal({ lines, className = 'h1' }: { lines: ReactNode[]; className?: string }) {
  return (
    <motion.h1 className={className} initial="hidden" animate="visible" variants={stagger(0.1, 0.05)}>
      {lines.map((line, i) => (
        <span key={i} className="-mb-[0.22em] -mt-[0.28em] block pb-[0.22em] pt-[0.28em] [overflow-y:clip]">
          <motion.span className="inline-block" variants={lineUp}>
            {line}
          </motion.span>
        </span>
      ))}
    </motion.h1>
  );
}

/** Small labels decode like a terminal before they settle. */
export function Scramble({ text, className = '', chars = 'AURIC01/<>·' }: { text: string; className?: string; chars?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const tween = gsap.to(el, { duration: 0.9, ease: 'none', scrambleText: { text, chars, revealDelay: 0.2, speed: 0.8 } });
    return () => {
      tween.kill();
      el.textContent = text;
    };
  }, [text, chars]);
  return (
    <span ref={ref} className={className} aria-label={text}>
      {text}
    </span>
  );
}

/** Numbers scramble through digits, then land: the website's big-number effect. */
export function CountUp({ value, className = '', pad = 0, suffix = '' }: { value: number; className?: string; pad?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const text = `${String(value).padStart(pad, '0')}${suffix}`;
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const tween = gsap.to(el, { duration: 0.8, ease: 'none', scrambleText: { text, chars: '0123456789', speed: 0.5 } });
    return () => {
      tween.kill();
      el.textContent = text;
    };
  }, [text]);
  return (
    <span ref={ref} className={className} aria-label={text}>
      {text}
    </span>
  );
}

/** A bar that draws itself from zero to `value` percent. */
export function DrawBar({ value, className = '', tone = 'bg-gold' }: { value: number; className?: string; tone?: string }) {
  return (
    <div className={`h-[4px] w-full overflow-hidden rounded-full bg-cream/[.08] ${className}`} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className={`h-full origin-left rounded-full ${tone}`} initial={{ scaleX: 0 }} animate={{ scaleX: value / 100 }} transition={{ duration: 1.1, ease: EASE, delay: 0.15 }} />
    </div>
  );
}

/** A ring that fills to `value` percent, with the number in the middle. */
export function ProgressRing({ value, size = 76, stroke = 5, label }: { value: number; size?: number; stroke?: number; label?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--c-cream) / .1)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--gold)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ duration: 1.2, ease: EASE, delay: 0.1 }}
        />
      </svg>
      <span className="absolute font-display font-bold tracking-[-0.04em]" style={{ fontSize: size * 0.26 }}>
        {label ?? <CountUp value={value} suffix="%" />}
      </span>
    </span>
  );
}

/**
 * The website's curtain: a gold sheet and an ink sheet with the sun. Plays once when the app opens after sign-in
 * and whenever a staff member switches workspace (dispatch `auric:curtain`).
 */
export function Curtain() {
  const root = useRef<HTMLDivElement>(null);
  const gold = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current!;
    if (prefersReducedMotion()) {
      el.style.display = 'none';
      return;
    }
    const lift = () => {
      gsap
        .timeline({ defaults: { ease: 'power4.inOut' } })
        .set(el, { display: 'block' })
        .set([ink.current, gold.current], { yPercent: 0 })
        .fromTo(mark.current, { scale: 0.6, opacity: 0, rotate: -60 }, { scale: 1, opacity: 1, rotate: 0, duration: 0.35, ease: 'back.out(2)' })
        .to(mark.current, { scale: 0.6, opacity: 0, duration: 0.2, ease: 'power2.in' }, '+=0.15')
        .to(ink.current, { yPercent: -100, duration: 0.55 }, '<0.05')
        .to(gold.current, { yPercent: -100, duration: 0.55 }, '<0.06')
        .set(el, { display: 'none' });
    };
    lift();
    window.addEventListener('auric:curtain', lift);
    return () => window.removeEventListener('auric:curtain', lift);
  }, []);
  return (
    <div ref={root} className="pointer-events-none fixed inset-0 z-[200]" aria-hidden="true">
      <div ref={gold} className="absolute inset-0 bg-gold" />
      <div ref={ink} className="absolute inset-0 flex items-center justify-center bg-ink">
        <div ref={mark}>
          <AuricMark size={72} className="text-gold" />
        </div>
      </div>
    </div>
  );
}

export const playCurtain = () => window.dispatchEvent(new Event('auric:curtain'));

/** The website's spinning badge: a ring of mono text turning around the sun. */
export function SpinningBadge({ text, size = 170 }: { text: string; size?: number }) {
  return (
    <div aria-hidden="true" className="relative" style={{ width: size, height: size }}>
      <div className="absolute inset-0 animate-[spin_22s_linear_infinite] motion-reduce:animate-none">
        <svg viewBox="0 0 200 200" width={size} height={size} className="block overflow-visible">
          <defs>
            <path id="ws-badge" d="M100,100 m-78,0 a78,78 0 1,1 156,0 a78,78 0 1,1 -156,0" />
          </defs>
          <circle cx="100" cy="100" r="96" fill="none" stroke="rgb(var(--c-cream) / .18)" strokeWidth="1" />
          <text fontFamily="Geist Mono, monospace" fontSize="13" fontWeight="500" fill="rgb(var(--c-cream))">
            <textPath href="#ws-badge" textLength="486" lengthAdjust="spacing">
              {text}
            </textPath>
          </text>
        </svg>
      </div>
      <div className="absolute inset-0 grid place-items-center text-gold">
        <AuricMark size={size * 0.34} />
      </div>
    </div>
  );
}
