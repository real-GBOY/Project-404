import type { AuricConfig } from "@core/kernel/config.js";

/**
 * Cookie and CSRF rules for the MFM Workspace session. Pure functions, shared by the Node
 * controller and the Cloudflare edge adapter.
 *
 * - The refresh token lives only in `__Host-mfm_rt`: HttpOnly (no script can read it), Secure,
 *   SameSite=Strict, Path=/ and no Domain (the `__Host-` prefix forbids one), so it is never sent
 *   to other subdomains or cross-site.
 * - The access token is returned in the body and kept in memory by the dashboard, never in
 *   localStorage.
 * - Cookie-authenticated endpoints (refresh, logout) also require the `X-AURIC-CSRF: 1` header,
 *   which a cross-site form cannot send, and an allowed Origin when the browser sends one.
 */

export const REFRESH_COOKIE = "__Host-mfm_rt";
export const CSRF_HEADER = "x-auric-csrf";

export function refreshCookie(token: string, maxAgeSeconds: number): string {
  return `${REFRESH_COOKIE}=${encodeURIComponent(token)}; Max-Age=${maxAgeSeconds}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function clearRefreshCookie(): string {
  return `${REFRESH_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim()) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Origins allowed to drive the session: the app URL plus any configured CORS origins (`*.x` = suffix). */
export function isAllowedOrigin(origin: string | undefined, config: Pick<AuricConfig, "appUrl" | "corsOrigins">): boolean {
  if (!origin) return true; // non-browser clients send no Origin; the CSRF header is still required
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  const allowed = [new URL(config.appUrl).origin, ...config.corsOrigins];
  return allowed.some((a) => {
    if (a.startsWith("*.")) return o.hostname.endsWith(a.slice(1)) && o.protocol === "https:";
    try {
      return new URL(a).origin === o.origin;
    } catch {
      return false;
    }
  });
}
