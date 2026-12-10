import { useEffect, useSyncExternalStore } from 'react';
import { api, readSession } from './api';
import { getLang } from './i18n';

/*
 * Time tracking on the client: the running timer (one per person, shared by the top bar and every task page) and
 * helpers to read and write durations.
 */
export type TimeEntry = {
  id: string;
  projectId: string;
  projectName: string;
  taskId: string | null;
  taskTitle: string | null;
  userId: string;
  userName?: string;
  workDate: string;
  minutes: number;
  startedAt: string | null;
  endedAt: string | null;
  note: string;
  billable: boolean;
  invoiced: boolean;
  running: boolean;
};

let running: TimeEntry | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function refreshTimer() {
  if (!readSession()) return;
  try {
    running = await api<TimeEntry | null>('/workspace/time/running');
  } catch {
    running = null;
  }
  loaded = true;
  emit();
}

export async function startTimer(input: { projectId: string; taskId?: string | null; note?: string }) {
  const r = await api<{ started: TimeEntry; stopped: TimeEntry | null }>('/workspace/time/start', { method: 'POST', body: input });
  running = r.started;
  emit();
  return r;
}

export async function stopTimer() {
  const r = await api<TimeEntry>('/workspace/time/stop', { method: 'POST' });
  running = null;
  emit();
  return r;
}

/** The running timer, kept fresh (every 60 s, and when the tab comes back into view). */
export function useRunningTimer(enabled = true) {
  const value = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => running,
    () => running,
  );
  useEffect(() => {
    if (!enabled) return;
    if (!loaded) void refreshTimer();
    const id = window.setInterval(() => void refreshTimer(), 60_000);
    const onVisible = () => document.visibilityState === 'visible' && void refreshTimer();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
  return enabled ? value : null;
}

/** A clock that ticks every second while `on`. */
export function useTick(on: boolean) {
  const now = useSyncExternalStore(
    (fn) => {
      if (!on) return () => undefined;
      const id = window.setInterval(fn, 1000);
      return () => window.clearInterval(id);
    },
    () => (on ? Math.floor(Date.now() / 1000) : 0),
    () => 0,
  );
  return now;
}

/** "1h 30m", "1:30", "90m", "1.5h", "1.5", "90" (bare numbers over 12 are minutes, else hours). Null if unreadable. */
export function parseDuration(text: string): number | null {
  const s = text.trim().toLowerCase().replace(',', '.').replace(/\s+/g, ' ');
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+):([0-5]\d)$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/)) && (m[1] || m[2])) return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0));
  if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) {
    const n = Number(m[1]);
    return Math.round(n > 12 ? n : n * 60);
  }
  return null;
}

/** 95 -> "1h 35m", 30 -> "30m", 120 -> "2h". */
export function fmtMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (getLang() === 'ar') return h && m ? `${h} س ${m} د` : h ? `${h} س` : `${m} د`;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

/** Seconds -> "1:05:09" / "5:09". */
export function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const elapsedSeconds = (startedAt: string | null, nowSec: number) => (startedAt ? nowSec - Math.floor(new Date(startedAt).getTime() / 1000) : 0);
