import { useState } from 'react';
import { elapsedSeconds, fmtClock, fmtMinutes, stopTimer, useRunningTimer, useTick } from '../lib/time';
import { t } from '../lib/translate';

/**
 * The running timer in the top bar, on every page: what is being timed, a ticking clock, and Stop. Nothing shows
 * when no timer runs. Stopping records the minutes on that task.
 */
export function TimerPill() {
  const timer = useRunningTimer();
  const now = useTick(!!timer);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  if (!timer) return done ? <span className="lab !text-gold" role="status">{done}</span> : null;
  const label = timer.taskTitle ?? timer.projectName;
  return (
    <span className="flex items-center gap-1 rounded-full border border-[rgba(220,167,51,.45)] bg-[rgba(220,167,51,.08)] py-1 pe-1 ps-3" role="timer" aria-label={`${t('Timer running')}: ${label}`}>
      <span className="relative me-1 flex h-2 w-2" aria-hidden="true">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-gold" />
      </span>
      <a href={timer.taskId ? `#/tasks/${timer.taskId}` : `#/projects/${timer.projectId}`} className="hidden max-w-[180px] truncate text-[12.5px] text-copy hover:text-gold sm:inline" title={label}>{label}</a>
      <span className="ms-1 font-mono text-[13px] tabular-nums text-cream">{fmtClock(elapsedSeconds(timer.startedAt, now))}</span>
      <button
        className="ms-1 grid h-7 place-items-center rounded-full bg-gold px-3 text-[12px] font-semibold text-[#141414] transition-opacity hover:opacity-90 disabled:opacity-50"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await stopTimer();
            setDone(`${t('Logged')} ${fmtMinutes(r.minutes)}`);
            window.setTimeout(() => setDone(null), 4000);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('Stop')}
      </button>
    </span>
  );
}
