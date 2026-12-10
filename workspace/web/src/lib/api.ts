/*
 * HTTP client for the AURIC Workspace API. The session (access + refresh token, active organization)
 * lives in this browser's localStorage; an expired access token is renewed once with the refresh token,
 * and if that fails the session ends and the app returns to the sign-in screen.
 *
 * Several tabs share one session. Refresh tokens are single-use (the server rotates them, and treats a reused one as
 * theft and signs the person out everywhere), so tabs must never refresh with a token another tab already used:
 * every tab follows the stored session as it changes, and renewals are serialised across tabs with a Web Lock.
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

// Another tab signed in, renewed the session or signed out: follow it, so this tab never reuses an old token.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    try {
      session = e.newValue ? (JSON.parse(e.newValue) as Session) : null;
    } catch {
      session = null;
    }
    listeners.forEach((l) => l());
  });
}

/** The stored session, read fresh from localStorage (another tab may have renewed it). */
function storedSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return session;
  }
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

/**
 * Renew the session after a 401 for `failedToken`. One renewal at a time across all tabs; if another tab already
 * renewed it (the stored access token is no longer the one that failed), use that instead of refreshing again.
 */
async function refresh(failedToken?: string | null): Promise<boolean> {
  refreshing ??= (async () => {
    const run = async () => {
      const s = storedSession();
      if (!s) {
        writeSession(null);
        return false;
      }
      if (failedToken && s.accessToken !== failedToken) {
        session = s; // another tab renewed it meanwhile
        return true;
      }
      try {
        const r = await raw('/auth/refresh', {
          method: 'POST',
          body: JSON.stringify({ refreshToken: s.refreshToken, ...(s.organizationId ? { organizationId: s.organizationId } : {}) }),
        });
        writeSession({ ...s, accessToken: r.tokens.accessToken, refreshToken: r.tokens.refreshToken });
        return true;
      } catch (e) {
        // A network hiccup is not a reason to sign out; a refused token is.
        if (!(e instanceof ApiError)) return false;
        const now = storedSession();
        if (now && now.refreshToken !== s.refreshToken) {
          session = now;
          return true;
        }
        writeSession(null);
        return false;
      }
    };
    try {
      const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
      return locks ? await locks.request('auric-workspace-refresh', run) : await run();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let used: string | undefined;
  const call = () => {
    used = readSession()?.accessToken;
    return raw(path, {
      method: init.method ?? 'GET',
      token: used,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  };
  try {
    return (await call()) as T;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && readSession() && (await refresh(used))) return (await call()) as T;
    throw e;
  }
}

/** Upload one file as multipart/form-data (fields first, then the file), renewing the session once if needed. */
export async function uploadFile<T = unknown>(path: string, file: File, fields: Record<string, string> = {}): Promise<T> {
  let used: string | undefined;
  const send = async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v) form.append(k, v);
    form.append('file', file, file.name);
    const token = (used = readSession()?.accessToken);
    const res = await fetch(`${BASE}${path}`, { method: 'POST', body: form, headers: token ? { authorization: `Bearer ${token}` } : {} });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const e = (body as { error?: { code?: string; message?: string } } | null)?.error;
      throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Upload failed (${res.status})`);
    }
    return body as T;
  };
  try {
    return await send();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && readSession() && (await refresh(used))) return send();
    throw e;
  }
}

/** Download a protected file: fetched with the session, saved through a temporary object URL (no public link). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  let used: string | undefined;
  const get = async () => {
    const token = (used = readSession()?.accessToken);
    const res = await fetch(`${BASE}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) {
      const text = await res.text();
      const e = text ? (JSON.parse(text) as { error?: { code?: string; message?: string } }).error : undefined;
      throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Download failed (${res.status})`);
    }
    return res.blob();
  };
  let blob: Blob;
  try {
    blob = await get();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && readSession() && (await refresh(used))) blob = await get();
    else throw e;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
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
