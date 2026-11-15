import { createContext, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import {
  CLIENT,
  DELIVERABLES,
  NOTICES,
  PROJECTS,
  REQUESTS,
  THREADS,
  type ClientRequest,
  type Deliverable,
  type Notice,
  type Thread,
} from './data';

/*
 * Prototype state. Everything lives in memory for this browser tab: approving, sending a
 * request or a message changes what you see here, and a reload starts the demo over.
 * There is no server, sign-in or real-time sync behind it.
 */

type State = {
  deliverables: Deliverable[];
  requests: ClientRequest[];
  threads: Thread[];
  notices: Notice[];
  toast: string | null;
};

type Action =
  | { type: 'approve'; id: string }
  | { type: 'changes'; id: string; note: string }
  | { type: 'request'; request: Omit<ClientRequest, 'id' | 'status' | 'created' | 'log'> }
  | { type: 'go-ahead'; id: string }
  | { type: 'message'; threadId: string; text: string }
  | { type: 'read-all' }
  | { type: 'read'; id: string }
  | { type: 'toast'; text: string | null };

const now = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `2026-11-14T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'approve':
      return {
        ...s,
        deliverables: s.deliverables.map((d) => (d.id === a.id ? { ...d, status: 'approved' } : d)),
        toast: 'Approved. The team has been told.',
      };
    case 'changes': {
      const d = s.deliverables.find((x) => x.id === a.id);
      if (!d) return s;
      const id = `R-${1043 + s.requests.length - REQUESTS.length}`;
      const req: ClientRequest = {
        id,
        projectId: d.projectId,
        title: `Changes to ${d.title.toLowerCase()} v${d.versions[0].v}`,
        type: 'Revision',
        detail: a.note,
        priority: 'Normal',
        status: 'submitted',
        created: '2026-11-14',
        files: [],
        log: [{ date: '2026-11-14', text: 'Sent from the review of ' + d.title }],
      };
      return {
        ...s,
        deliverables: s.deliverables.map((x) => (x.id === a.id ? { ...x, status: 'changes' } : x)),
        requests: [req, ...s.requests],
        toast: `Changes sent as request ${id}.`,
      };
    }
    case 'request': {
      const id = `R-${1043 + s.requests.length - REQUESTS.length}`;
      const req: ClientRequest = {
        ...a.request,
        id,
        status: 'submitted',
        created: '2026-11-14',
        log: [{ date: '2026-11-14', text: 'Request submitted' }],
      };
      return { ...s, requests: [req, ...s.requests], toast: `Request ${id} sent to your team.` };
    }
    case 'go-ahead':
      return {
        ...s,
        requests: s.requests.map((r) =>
          r.id === a.id
            ? { ...r, status: 'in-progress', log: [...r.log, { date: '2026-11-14', text: 'You gave the go-ahead. Added to the plan.' }] }
            : r,
        ),
        toast: 'Go-ahead sent. Sara will update the timeline.',
      };
    case 'message':
      return {
        ...s,
        threads: s.threads.map((t) =>
          t.id === a.threadId ? { ...t, messages: [...t.messages, { from: CLIENT.user.id, at: now(), text: a.text }] } : t,
        ),
      };
    case 'read-all':
      return { ...s, notices: s.notices.map((n) => ({ ...n, read: true })) };
    case 'read':
      return { ...s, notices: s.notices.map((n) => (n.id === a.id ? { ...n, read: true } : n)) };
    case 'toast':
      return { ...s, toast: a.text };
  }
}

const Ctx = createContext<{ s: State; dispatch: (a: Action) => void } | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, dispatch] = useReducer(reducer, {
    deliverables: DELIVERABLES,
    requests: REQUESTS,
    threads: THREADS,
    notices: NOTICES,
    toast: null,
  });

  useEffect(() => {
    if (!s.toast) return;
    const id = window.setTimeout(() => dispatch({ type: 'toast', text: null }), 3600);
    return () => window.clearTimeout(id);
  }, [s.toast]);

  const value = useMemo(() => ({ s, dispatch }), [s]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}

export const projectById = (id: string) => PROJECTS.find((p) => p.id === id);

/* ── Routing: hash based, no router dependency (same approach as the website) ── */

export type Route =
  | { view: 'overview' }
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
