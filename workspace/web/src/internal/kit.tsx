import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import { getLang } from '../lib/i18n';

/* Small helpers shared by the internal (AURIC) screens. */

export type Ctx = { organizationId: string; organizationName: string; kind: 'internal' | 'client'; isStaff: boolean };

export function useLoad<T>(path: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: path !== null });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (path === null) return;
    const mine = ++seq.current;
    try {
      const data = await api<T>(path);
      if (mine === seq.current) setState({ data, error: null, loading: false });
    } catch (e) {
      if (mine === seq.current) setState((p) => ({ data: p.data, error: e instanceof ApiError ? e.message : 'Could not load this.', loading: false }));
    }
  }, [path]);
  useEffect(() => {
    setState((p) => ({ ...p, loading: path !== null }));
    void load();
  }, [load, path]);
  return { ...state, reload: load };
}

const ToastCtx = createContext<(text: string) => void>(() => undefined);
export const ToastProvider = ToastCtx.Provider;
export const useToast = () => useContext(ToastCtx);

/** Run a mutation: toast the outcome (success text, or the server's reason), then call `after`. */
export function useAct() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = useCallback(
    async (fn: () => Promise<unknown>, ok: string, after?: () => void | Promise<void>) => {
      setBusy(true);
      try {
        await fn();
        toast(ok);
        await after?.();
        return true;
      } catch (e) {
        toast(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { act, busy };
}

export const post = (path: string, body?: unknown) => api(path, { method: 'POST', ...(body !== undefined ? { body } : {}) });
export const patch = (path: string, body: unknown) => api(path, { method: 'PATCH', body });
export const del = (path: string) => api(path, { method: 'DELETE' });
export const put = (path: string, body: unknown) => api(path, { method: 'PUT', body });

export function Loading({ what = 'Loading' }: { what?: string }) {
  return (
    <p className="lab py-10" role="status">
      {what}…
    </p>
  );
}

export function ErrorNote({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="panel flex flex-col items-start gap-3 p-5" role="alert">
      <p className="text-[14.5px] text-gold">{message}</p>
      {retry && (
        <button className="btn btn-line !min-h-[36px]" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="lab">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </label>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export function shortDate(v?: string | null) {
  if (!v) return '—';
  const [y, m, d] = v.slice(0, 10).split('-').map(Number);
  return `${d} ${(getLang() === 'ar' ? MONTHS_AR : MONTHS)[(m ?? 1) - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ''}`;
}

export const label = (s: string) => s.replace(/[_-]/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function StatusPill({ value, text }: { value: string; text?: string }) {
  const tone = ['completed', 'active', 'approved', 'done', 'accepted', 'converted', 'published'].includes(value)
    ? 'text-ok'
    : ['in_progress', 'in_review', 'awaiting_feedback', 'under_review', 'submitted'].includes(value)
      ? 'text-gold'
      : ['revision_needed', 'changes_requested'].includes(value)
        ? 'text-[#f08a6c]'
        : ['on_hold', 'pending', 'paused', 'todo', 'draft'].includes(value)
          ? 'text-cream'
          : 'text-muted';
  return <span className={`tag ${tone}`}>{text ?? label(value)}</span>;
}

/** Copy text; falls back to selecting nothing if the browser refuses (the caller shows the text anyway). */
/** Copy to the clipboard. Never hangs: a browser that holds the request (unfocused window, pending permission) counts as "not copied" after 1.5 s. */
export async function copyText(text: string): Promise<boolean> {
  try {
    return await Promise.race([
      navigator.clipboard.writeText(text).then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
    ]);
  } catch {
    return false;
  }
}

export const STATUS_OPTIONS = [
  ['planning', 'Planning'],
  ['in_progress', 'In progress'],
  ['on_hold', 'On hold'],
  ['completed', 'Completed'],
  ['archived', 'Archived'],
] as const;

/** A short "3 days ago" / "in 2 days" for timestamps. */
export function ago(v?: string | null) {
  if (!v) return '';
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  const ar = getLang() === 'ar';
  if (s < 60) return ar ? 'الآن' : 'just now';
  if (s < 3600) return ar ? `قبل ${Math.floor(s / 60)} د` : `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return ar ? `قبل ${Math.floor(s / 3600)} س` : `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return ar ? `قبل ${Math.floor(s / 86400)} يوم` : `${Math.floor(s / 86400)} d ago`;
  return shortDate(v);
}

/** Overdue when the date is before today (dates are YYYY-MM-DD). */
export const overdue = (d?: string | null) => !!d && d.slice(0, 10) < new Date().toISOString().slice(0, 10);

/** Panel wrapper used across screens. */
export function Panel({ title, aside, children, className = '' }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6 ${className}`}>
      {(title || aside) && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          {title && <h2 className="h3">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}
