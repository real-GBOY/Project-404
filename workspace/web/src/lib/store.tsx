import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { DELIVERABLES, PROJECTS, REQUESTS, type ClientRequest, type Deliverable, type Notice, type RequestType, type Thread } from './data';
import { addPerson, loadWorkspace, markNoticesSeen } from './load';
import { useAuth } from './auth';

/*
 * Server-backed state. The registries in `data.ts` hold what the API returned; this store loads them
 * after sign-in, exposes snapshots to the views, and turns the user's actions into API calls followed
 * by a reload, so what's on screen is always what the server holds.
 */

type NewRequest = { projectId: string; title: string; type: RequestType; detail: string; priority: 'Normal' | 'High'; preferred?: string };

type Action =
  | { type: 'approve'; id: string }
  | { type: 'changes'; id: string; note: string }
  | { type: 'request'; request: NewRequest }
  | { type: 'cancel'; id: string }
  | { type: 'message'; threadId: string; text: string }
  | { type: 'read-all' }
  | { type: 'read'; id: string }
  | { type: 'toast'; text: string | null };

type State = {
  load: 'loading' | 'ready' | 'error';
  error: string | null;
  deliverables: Deliverable[];
  requests: ClientRequest[];
  notices: Notice[];
  threads: Thread[];
  toast: string | null;
};

const API_TYPE: Record<RequestType, string> = { Revision: 'revision', 'New task': 'new_task', 'Extra service': 'extra_service', Support: 'support' };

const Ctx = createContext<{ s: State; dispatch: (a: Action) => Promise<void>; reload: () => Promise<void>; refreshThreads: () => Promise<void> } | null>(null);

const pad = (n: number) => String(n).padStart(2, '0');
const localTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export function StoreProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const [s, setS] = useState<State>({ load: 'loading', error: null, deliverables: [], requests: [], notices: [], threads: [], toast: null });

  const snapshot = useCallback(
    (notices: Notice[]) => setS((p) => ({ ...p, load: 'ready', error: null, deliverables: [...DELIVERABLES], requests: [...REQUESTS], notices })),
    [],
  );

  const reload = useCallback(async () => {
    try {
      const { notices } = await loadWorkspace();
      snapshot(notices);
    } catch (e) {
      setS((p) => ({ ...p, load: 'error', error: message(e) }));
    }
  }, [snapshot]);

  useEffect(() => {
    setS((p) => ({ ...p, load: 'loading' }));
    void reload();
  }, [reload, userId]);

  useEffect(() => {
    if (!s.toast) return;
    const id = window.setTimeout(() => setS((p) => ({ ...p, toast: null })), 3600);
    return () => window.clearTimeout(id);
  }, [s.toast]);

  /** Each project has one conversation (Core messaging). Make sure they exist, then read their history. */
  const refreshThreads = useCallback(async () => {
    try {
      const threads: Thread[] = [];
      for (const p of PROJECTS) {
        let conversationId: string;
        try {
          conversationId = (await api<{ conversationId: string }>(`/workspace/projects/${p.id}/conversation`, { method: 'POST' })).conversationId;
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) continue; // nobody else on the project yet
          throw e;
        }
        const page = await api<{ messages: { senderId: string; body: string; createdAt: string; deletedAt: string | null }[] }>(
          `/conversations/${conversationId}/messages?limit=100`,
        );
        // Everyone in the thread, so each message shows its sender's name (staff and colleagues alike).
        const conv = await api<{ members: { userId: string; displayName: string }[] }>(`/conversations/${conversationId}`);
        for (const m of conv.members) if (m.userId !== userId) addPerson(m.userId, m.displayName, '');
        threads.push({
          id: conversationId,
          projectId: p.id,
          title: p.name,
          messages: page.messages.filter((m) => !m.deletedAt).map((m) => ({ from: m.senderId, at: localTime(m.createdAt), text: m.body })),
        });
      }
      setS((prev) => ({ ...prev, threads }));
    } catch (e) {
      setS((prev) => ({ ...prev, toast: message(e) }));
    }
  }, [userId]);

  const say = (text: string | null) => setS((p) => ({ ...p, toast: text }));

  const dispatch = useCallback(
    async (a: Action) => {
      try {
        switch (a.type) {
          case 'approve':
            await api(`/workspace/deliverables/${a.id}/decision`, { method: 'POST', body: { decision: 'approved' } });
            await reload();
            say('Approved. Your AURIC team has been told.');
            break;
          case 'changes':
            await api(`/workspace/deliverables/${a.id}/decision`, { method: 'POST', body: { decision: 'changes_requested', comment: a.note } });
            await reload();
            say('Changes sent as a new request.');
            break;
          case 'request': {
            const r = a.request;
            const created = await api<{ id: string }>('/workspace/requests', {
              method: 'POST',
              body: {
                projectId: r.projectId, type: API_TYPE[r.type], title: r.title, details: r.detail,
                priority: r.priority === 'High' ? 'high' : 'normal', ...(r.preferred ? { preferredOn: r.preferred } : {}),
              },
            });
            await reload();
            say('Request sent to your AURIC team.');
            window.location.hash = `/requests/${created.id}`;
            break;
          }
          case 'cancel':
            await api(`/workspace/requests/${a.id}/cancel`, { method: 'POST' });
            await reload();
            say('Request cancelled.');
            break;
          case 'message':
            await api(`/conversations/${a.threadId}/messages`, { method: 'POST', body: { body: a.text, clientMessageId: crypto.randomUUID() } });
            await refreshThreads();
            break;
          case 'read-all':
            markNoticesSeen(userId);
            setS((p) => ({ ...p, notices: p.notices.map((n) => ({ ...n, read: true })) }));
            break;
          case 'read':
            setS((p) => ({ ...p, notices: p.notices.map((n) => (n.id === a.id ? { ...n, read: true } : n)) }));
            break;
          case 'toast':
            say(a.text);
            break;
        }
      } catch (e) {
        say(message(e));
      }
    },
    [reload, refreshThreads, userId],
  );

  const value = useMemo(() => ({ s, dispatch, reload, refreshThreads }), [s, dispatch, reload, refreshThreads]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}

/** Load the project conversations while a messages screen is open, and keep them fresh. */
export function useThreads() {
  const { s, refreshThreads } = useStore();
  const ready = s.load === 'ready';
  useEffect(() => {
    if (!ready) return;
    void refreshThreads();
    const id = window.setInterval(() => void refreshThreads(), 8000);
    return () => window.clearInterval(id);
  }, [ready, refreshThreads]);
  return s.threads;
}

export const projectById = (id: string) => PROJECTS.find((p) => p.id === id);

/* ── Routing: hash based, no router dependency (same approach as the website) ── */

export type Route =
  | { view: 'overview' }
  | { view: 'sun' }
  | { view: 'projects' }
  | { view: 'project'; id: string; tab: string }
  | { view: 'requests'; id?: string; compose?: boolean; project?: string }
  | { view: 'deliverables'; id?: string }
  | { view: 'messages'; id?: string };

export function parse(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [a, b, c] = path.split('/').filter(Boolean);
  switch (a) {
    case 'projects':
      return b ? { view: 'project', id: b, tab: c ?? 'overview' } : { view: 'projects' };
    case 'requests':
      return b === 'new'
        ? { view: 'requests', compose: true, project: new URLSearchParams(query).get('project') ?? undefined }
        : { view: 'requests', id: b };
    case 'sun':
      return { view: 'sun' };
    case 'deliverables':
      return { view: 'deliverables', id: b };
    case 'messages':
      return { view: 'messages', id: b };
    default:
      return { view: 'overview' };
  }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (href: string) => {
  window.location.hash = href.replace(/^#/, '');
};
