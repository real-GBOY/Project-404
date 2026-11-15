/*
 * HTTP client for the AURIC Workspace API. The session (access + refresh token, active organization)
 * lives in this browser's localStorage; an expired access token is renewed once with the refresh token,
 * and if that fails the session ends and the app returns to the sign-in screen.
 */

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3100/api';
const KEY = 'auric-workspace-session';

export type Membership = { organizationId: string; slug: string; name: string; membershipRole: string };
export type SessionUser = { id: string; email: string; displayName: string | null };
export type Session = {
  accessToken: string;
  refreshToken: string;
  organizationId: string | null;
  organizationName: string | null;
  user: SessionUser;
  organizations: Membership[];
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let session: Session | null = null;
const listeners = new Set<() => void>();

export function readSession(): Session | null {
  if (session) return session;
  try {
    const raw = localStorage.getItem(KEY);
    session = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    session = null;
  }
  return session;
}

export function writeSession(next: Session | null) {
  session = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: the session simply lasts until the tab closes */
  }
  listeners.forEach((l) => l());
}

export function onSessionChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function raw(path: string, init: RequestInit & { token?: string | null } = {}) {
  const { token, ...rest } = init;
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: {
      ...(rest.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (res.status === 204) return null;
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const e = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Request failed (${res.status})`, e?.details);
  }
  return body;
}

let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  const s = readSession();
  if (!s) return false;
  refreshing ??= (async () => {
    try {
      const r = await raw('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: s.refreshToken, ...(s.organizationId ? { organizationId: s.organizationId } : {}) }),
      });
      writeSession({ ...s, accessToken: r.tokens.accessToken, refreshToken: r.tokens.refreshToken });
      return true;
    } catch {
      writeSession(null);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const call = () =>
    raw(path, {
      method: init.method ?? 'GET',
      token: readSession()?.accessToken,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  try {
    return (await call()) as T;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && readSession() && (await refresh())) return (await call()) as T;
    throw e;
  }
}

/** Sign in. Returns the session when an organization was resolved, otherwise the memberships to choose from. */
export async function login(email: string, password: string, organizationId?: string) {
  const r = await raw('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, ...(organizationId ? { organizationId } : {}) }),
  });
  const organizations: Membership[] = r.organizations;
  const claims = JSON.parse(atob(r.tokens.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { org?: string };
  const next: Session = {
    accessToken: r.tokens.accessToken,
    refreshToken: r.tokens.refreshToken,
    organizationId: claims.org ?? null,
    organizationName: organizations.find((o) => o.organizationId === claims.org)?.name ?? null,
    user: { id: r.user.id, email: r.user.email, displayName: r.user.displayName },
    organizations,
  };
  return next;
}

export async function logout() {
  const s = readSession();
  writeSession(null);
  if (s) await raw('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken: s.refreshToken }) }).catch(() => undefined);
}

export async function whoAmI(): Promise<{ permissions: string[] }> {
  return api('/me');
}

/** Switch the active organization (a staff member moving between AURIC and a client's workspace). */
export async function switchOrganization(organizationId: string): Promise<void> {
  const s = readSession();
  if (!s) throw new ApiError(401, 'auth.unauthenticated', 'Not signed in');
  const r = await raw('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: s.refreshToken, organizationId }) });
  writeSession({
    ...s,
    accessToken: r.tokens.accessToken,
    refreshToken: r.tokens.refreshToken,
    organizationId,
    organizationName: s.organizations.find((o) => o.organizationId === organizationId)?.name ?? null,
  });
}
