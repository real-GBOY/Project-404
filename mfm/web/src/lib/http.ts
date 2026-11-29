/**
 * The dashboard's only way to talk to the API.
 *
 * - The access token lives in this module's memory only (never localStorage or sessionStorage).
 * - The refresh token is an httpOnly cookie the browser sends itself; this code never sees it.
 * - On a 401 the client refreshes once through the cookie (with the CSRF header) and retries;
 *   if that fails the session is over and listeners are told (the app shows "session expired").
 * - A timer refreshes a minute before the access token expires, so editors are not interrupted.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface Session {
  accessToken: string;
  expiresIn: number;
  organizationId: string;
  permissions: string[];
  user?: { id: string; email: string; displayName: string | null; locale: string | null };
  organizations?: { organizationId: string; name: string; slug: string }[];
}

type Listener = (s: Session | null, reason?: "expired" | "signed_out") => void;

let current: Session | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let refreshing: Promise<Session | null> | null = null;
const listeners = new Set<Listener>();

export function onSession(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(s: Session | null, reason?: "expired" | "signed_out") {
  for (const fn of listeners) fn(s, reason);
}

export function setSession(s: Session | null, reason?: "expired" | "signed_out") {
  // Keep user/organizations from sign-in when a refresh returns only the token part.
  current = s ? { ...current, ...s, user: s.user ?? current?.user, organizations: s.organizations ?? current?.organizations } : null;
  if (timer) clearTimeout(timer);
  timer = null;
  if (current) {
    const ms = Math.max(10_000, (current.expiresIn - 60) * 1000);
    timer = setTimeout(() => void refreshSession(), ms);
  }
  emit(current, reason);
}

export const getSession = () => current;

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toError(status: number, body: unknown): ApiError {
  const e = (body as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
  return new ApiError(status, e?.code ?? `http_${status}`, e?.message ?? "Something went wrong. Please try again.", e?.details);
}

const CSRF = { "x-auric-csrf": "1" };

/** Refresh through the cookie. Concurrent callers share one request. Returns null if the session is over. */
export function refreshSession(organizationId?: string): Promise<Session | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch("/api/mfm/auth/refresh", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", ...CSRF },
        body: JSON.stringify(organizationId ? { organizationId } : {}),
      });
      const body = await parse(res);
      if (!res.ok) {
        if (current) setSession(null, "expired");
        return null;
      }
      setSession(body as Session);
      return current;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** Skip the bearer token (public auth endpoints). */
  anonymous?: boolean;
  csrf?: boolean;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const qs = opts.query
    ? "?" +
      new URLSearchParams(
        Object.entries(opts.query)
          .filter(([, v]) => v !== undefined && v !== null && v !== "")
          .map(([k, v]) => [k, String(v)]),
      ).toString()
    : "";
  const send = () =>
    fetch(`/api${path}${qs === "?" ? "" : qs}`, {
      method: opts.method ?? "GET",
      credentials: "same-origin",
      signal: opts.signal,
      headers: {
        ...(opts.body !== undefined || (opts.method && opts.method !== "GET") ? { "content-type": "application/json" } : {}),
        ...(!opts.anonymous && current ? { authorization: `Bearer ${current.accessToken}` } : {}),
        ...(opts.csrf ? CSRF : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : opts.method && opts.method !== "GET" ? "{}" : undefined,
    });

  let res = await send();
  if (res.status === 401 && !opts.anonymous && current) {
    const renewed = await refreshSession();
    if (!renewed) throw new ApiError(401, "mfm.auth.session_expired", "Your session has expired. Please sign in again.");
    res = await send();
  }
  const body = await parse(res);
  if (!res.ok) throw toError(res.status, body);
  return body as T;
}

/** Upload raw bytes to a presigned target (R2 in production, Core's local driver in development). */
export async function putBytes(upload: { url: string; method?: string; headers?: Record<string, string> }, file: File, onProgress?: (pct: number) => void): Promise<void> {
  const sameOrigin = upload.url.startsWith("/");
  // Core's local driver returns a target relative to the API root ("/files/…/bytes").
  const target = sameOrigin && !upload.url.startsWith("/api/") ? `/api${upload.url}` : upload.url;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method ?? "PUT", target);
    for (const [k, v] of Object.entries(upload.headers ?? {})) xhr.setRequestHeader(k, v);
    // Core's local development driver uploads through the API itself, which needs the bearer token.
    if (sameOrigin && current) xhr.setRequestHeader("authorization", `Bearer ${current.accessToken}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, "upload_failed", "The upload did not complete.")));
    xhr.onerror = () => reject(new ApiError(0, "upload_failed", "The upload did not complete. Check your connection."));
    xhr.send(file);
  });
}
