import { type CanActivate, type ExecutionContext, Inject, Injectable, NotFoundException, type NestMiddleware } from "@nestjs/common";
import type { AuricConfig } from "@core/kernel/config.js";
import { getContext } from "@core/kernel/logging/context.js";
import { CONFIG } from "@core/kernel/tokens.js";

/**
 * MFM's HTTP surface is an ALLOW-LIST. Core's modules register their own controllers
 * (`/api/auth`, `/api/organizations`, `/api/rbac`, `/api/notifications`, `/api/audit-logs`,
 * `/api/me`, most of `/api/files`), and MFM must not expose them:
 *
 *   - `/api/auth/login` returns the refresh token in the body (MFM keeps it in an httpOnly cookie),
 *     skips MFM's sign-in rate limits and its "may open the workspace" check;
 *   - `/api/organizations/:id/members` and `/api/rbac` change membership and roles without MFM's
 *     last-owner protection;
 *   - none of them is used by the MFM dashboard, which has its own `/api/mfm/*` equivalents.
 *
 * Anything not listed here answers 404, so a route Core adds later is closed until MFM opts in.
 * Core's services stay fully in use; only their HTTP routes are not reachable.
 */
const ALLOWED: { method?: string; pattern: RegExp }[] = [
  { pattern: /^\/api\/mfm(\/|$)/ },
  { pattern: /^\/api\/public\/mfm\// },
  { method: "GET", pattern: /^\/api\/health(\/|$)/ },
  // Core's local-disk storage driver upload target (development only; production uploads go
  // straight to R2). Local files are read back through /api/mfm/media/:id/content.
  { method: "PUT", pattern: /^\/api\/files\/[^/]+\/bytes$/ },
];

/** API docs, when explicitly enabled (AURIC_DOCS_ENABLED=true; off on Cloudflare). */
const DOCS = /^\/api\/docs(\/|-json|$)/;

export function isAllowedRoute(method: string, path: string, docsEnabled: boolean): boolean {
  if (docsEnabled && DOCS.test(path)) return true;
  return ALLOWED.some((r) => (!r.method || r.method === method || (r.method === "GET" && method === "HEAD")) && r.pattern.test(path));
}

interface RawRequest {
  method?: string;
  url?: string;
  /** Fastify's middleware layer strips the mount prefix from `url`; this keeps the full path. */
  originalUrl?: string;
}
interface RawResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: string): unknown;
}

@Injectable()
export class MfmRouteGate implements NestMiddleware {
  constructor(@Inject(CONFIG) private readonly config: AuricConfig) {}

  use(req: RawRequest, res: RawResponse, next: () => void): void {
    const method = (req.method ?? "GET").toUpperCase();
    const path = new URL(req.originalUrl ?? req.url ?? "/", "http://localhost").pathname;
    if (method === "OPTIONS" || isAllowedRoute(method, path, this.config.docsEnabled)) return next();
    res.statusCode = 404;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify({ error: { code: "request.invalid", message: `Cannot ${method} ${path}`, correlationId: getContext()?.correlationId } }));
  }
}

/**
 * The same allow-list as a global guard: defence in depth. Guards run on every route Nest
 * matched, however the middleware layer matched the path (e.g. absolute-form request targets,
 * GHSA for @nestjs/platform-fastify "path-scoped middleware bypass"), and `new URL()` parses
 * absolute-form URLs correctly.
 */
@Injectable()
export class MfmRouteGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: AuricConfig) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== "http") return true;
    const req = ctx.switchToHttp().getRequest<RawRequest & { raw?: RawRequest }>();
    const method = (req.method ?? "GET").toUpperCase();
    const target = req.raw?.url ?? req.originalUrl ?? req.url ?? "/";
    const path = new URL(target, "http://localhost").pathname;
    if (method === "OPTIONS" || isAllowedRoute(method, path, this.config.docsEnabled)) return true;
    throw new NotFoundException({ code: "request.invalid", message: `Cannot ${method} ${path}` });
  }
}
