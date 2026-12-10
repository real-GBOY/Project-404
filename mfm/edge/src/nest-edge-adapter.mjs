import { AbstractHttpAdapter } from "@nestjs/core";
import { RequestMethod } from "@nestjs/common";

/**
 * A NestJS HTTP adapter for Cloudflare Workers: the "edge HTTP adapter" of ADR-002.
 *
 * Fastify cannot run on Workers (its router and serializer compile code with `new Function`).
 * Instead of rewriting every route, this adapter plugs into Nest the same way Fastify does, so
 * Nest's own router keeps applying the SAME guards, pipes, middleware and exception filter to the
 * SAME controllers. Business logic, RBAC, validation and error shapes are unchanged.
 *
 * The request/reply objects mimic the subset of Fastify's API that AURIC Core and MFM use
 * (`req.headers/query/params/body/ip/protocol`, `reply.header/status/send/redirect`, and the raw
 * Node-style `setHeader` that Core's request-context middleware calls).
 */

const MAX_JSON_BODY = 1_048_576; // same 1 MiB cap as Core's Fastify config

class EdgeRequest {
  constructor(request, url, body) {
    this.method = request.method.toUpperCase();
    this.url = url.pathname + url.search;
    this.originalUrl = this.url;
    this.headers = {};
    request.headers.forEach((v, k) => {
      this.headers[k.toLowerCase()] = v;
    });
    this.query = parseQuery(url.searchParams);
    this.params = {};
    this.body = body;
    this.ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    this.protocol = url.protocol.replace(/:$/, "");
    this.hostname = url.hostname;
    this.host = url.host;
    this.socket = { remoteAddress: this.ip };
    this.raw = this;
  }
}

class EdgeReply {
  constructor() {
    this.statusCode = 200;
    this.headersMap = new Headers();
    this.body = null;
    this.sent = false;
    this.raw = this;
  }
  // Fastify-style
  header(name, value) {
    this.setHeader(name, value);
    return this;
  }
  headers(obj) {
    for (const [k, v] of Object.entries(obj)) this.setHeader(k, v);
    return this;
  }
  status(code) {
    this.statusCode = code;
    return this;
  }
  code(code) {
    return this.status(code);
  }
  type(contentType) {
    return this.header("content-type", contentType);
  }
  hasHeader(name) {
    return this.headersMap.has(name);
  }
  redirect(url, code = 302) {
    // Fastify 5 is redirect(url, code); accept the old (code, url) order too.
    const [to, status] = typeof url === "number" ? [code, url] : [url, code];
    this.statusCode = status;
    this.setHeader("location", to);
    return this.send(null);
  }
  send(payload) {
    if (this.sent) return this;
    if (payload === undefined || payload === null) {
      this.body = null;
    } else if (payload instanceof Uint8Array || payload instanceof ArrayBuffer || typeof payload === "string") {
      this.body = payload;
      if (typeof payload === "string" && !this.headersMap.has("content-type")) this.setHeader("content-type", "text/plain; charset=utf-8");
    } else {
      this.body = JSON.stringify(payload);
      if (!this.headersMap.has("content-type")) this.setHeader("content-type", "application/json; charset=utf-8");
    }
    this.sent = true;
    return this;
  }
  // Node-style (Core's middleware writes to the raw response)
  setHeader(name, value) {
    const key = String(name).toLowerCase();
    if (key === "set-cookie") {
      for (const v of Array.isArray(value) ? value : [value]) this.headersMap.append(key, String(v));
    } else {
      this.headersMap.set(key, Array.isArray(value) ? value.join(", ") : String(value));
    }
    return this;
  }
  getHeader(name) {
    return this.headersMap.get(String(name).toLowerCase()) ?? undefined;
  }
  removeHeader(name) {
    this.headersMap.delete(String(name).toLowerCase());
    return this;
  }
  end(payload) {
    return this.send(payload ?? null);
  }
  toResponse(method) {
    const noBody = method === "HEAD" || this.statusCode === 204 || this.statusCode === 304;
    return new Response(noBody ? null : this.body, { status: this.statusCode, headers: this.headersMap });
  }
}

function parseQuery(params) {
  const out = {};
  for (const [k, v] of params) {
    if (k in out) out[k] = Array.isArray(out[k]) ? [...out[k], v] : [out[k], v];
    else out[k] = v;
  }
  return out;
}

/** Compile a Nest route path (`/api/mfm/articles/:id`, `/api/{*path}`) into a matcher. */
function compilePath(path) {
  const segments = path.split("/").filter(Boolean);
  return (pathname) => {
    const parts = pathname.split("/").filter(Boolean);
    const params = {};
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg === "*" || /^\{\*\w*\}$/.test(seg) || /^\*\w+$/.test(seg)) {
        const name = seg.replace(/[{}*]/g, "") || "path";
        params[name] = parts.slice(i).map(safeDecode).join("/");
        return params;
      }
      const part = parts[i];
      if (seg.startsWith(":")) {
        const optional = seg.endsWith("?");
        const name = seg.slice(1).replace(/\?$/, "");
        if (part === undefined) {
          if (optional) continue;
          return null;
        }
        params[name] = safeDecode(part);
        continue;
      }
      if (part !== seg) return null;
    }
    return parts.length === segments.length ? params : null;
  };
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const METHOD_NAMES = {
  [RequestMethod.GET]: "GET",
  [RequestMethod.POST]: "POST",
  [RequestMethod.PUT]: "PUT",
  [RequestMethod.DELETE]: "DELETE",
  [RequestMethod.PATCH]: "PATCH",
  [RequestMethod.OPTIONS]: "OPTIONS",
  [RequestMethod.HEAD]: "HEAD",
};

export class EdgeHttpAdapter extends AbstractHttpAdapter {
  constructor() {
    super({});
    this.routes = [];
    this.middleware = [];
  }

  // ─── route registration (called by Nest's router explorer) ───
  addRoute(method, path, handler) {
    this.routes.push({ method, path, match: compilePath(this.normalizePath(path)), handler });
  }
  get(path, handler) {
    this.addRoute("GET", path, handler);
  }
  post(path, handler) {
    this.addRoute("POST", path, handler);
  }
  put(path, handler) {
    this.addRoute("PUT", path, handler);
  }
  patch(path, handler) {
    this.addRoute("PATCH", path, handler);
  }
  delete(path, handler) {
    this.addRoute("DELETE", path, handler);
  }
  head(path, handler) {
    this.addRoute("HEAD", path, handler);
  }
  options(path, handler) {
    this.addRoute("OPTIONS", path, handler);
  }
  all(path, handler) {
    this.addRoute("ALL", path, handler);
  }

  createMiddlewareFactory(requestMethod) {
    const method = METHOD_NAMES[requestMethod] ?? "ALL";
    return (path, callback) => {
      this.middleware.push({ method, match: compilePath(this.normalizePath(path)), callback });
    };
  }

  // ─── request handling ───
  /** Turn a Workers Request into a Response by running Nest's middleware and route handler. */
  async handle(request) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const reply = new EdgeReply();

    let body;
    try {
      body = await readBody(request);
    } catch (e) {
      reply.status(e.status ?? 400).send({ error: { code: e.code ?? "request.invalid", message: e.message } });
      return reply.toResponse(method);
    }
    const req = new EdgeRequest(request, url, body);

    for (const m of this.middleware) {
      if ((m.method !== "ALL" && m.method !== method) || !m.match(url.pathname)) continue;
      await new Promise((resolve, reject) => {
        try {
          const r = m.callback(req, reply, (err) => (err ? reject(err) : resolve()));
          if (r && typeof r.then === "function") r.then(() => reply.sent && resolve(), reject);
        } catch (err) {
          reject(err);
        }
      });
      if (reply.sent) return reply.toResponse(method);
    }

    const lookup = method === "HEAD" ? ["HEAD", "GET"] : [method];
    let route = null;
    let params = null;
    for (const want of lookup) {
      for (const r of this.routes) {
        if (r.method !== want && r.method !== "ALL") continue;
        params = r.match(url.pathname);
        if (params) {
          route = r;
          break;
        }
      }
      if (route) break;
    }
    if (!route) {
      reply.status(404).send({ error: { code: "request.invalid", message: `Cannot ${method} ${url.pathname}` } });
      return reply.toResponse(method);
    }
    req.params = params;
    await route.handler(req, reply, () => undefined);
    if (!reply.sent) reply.status(500).send({ error: { code: "internal", message: "Something went wrong." } });
    return reply.toResponse(method);
  }

  // ─── the rest of Nest's HttpServer contract ───
  reply(response, body, statusCode) {
    if (statusCode) response.status(statusCode);
    if (body && typeof body.getStream === "function") {
      // StreamableFile: not used by MFM; refuse loudly rather than send something wrong.
      response.status(500).send({ error: { code: "internal", message: "Streaming responses are not supported on the edge." } });
      return;
    }
    return response.send(body);
  }
  status(response, statusCode) {
    return response.status(statusCode);
  }
  end(response, message) {
    return response.end(message);
  }
  redirect(response, statusCode, url) {
    return response.redirect(url, statusCode);
  }
  isHeadersSent(response) {
    return response.sent;
  }
  getHeader(response, name) {
    return response.getHeader(name);
  }
  setHeader(response, name, value) {
    return response.setHeader(name, value);
  }
  appendHeader(response, name, value) {
    const prev = response.getHeader(name);
    return response.setHeader(name, prev ? `${prev}, ${value}` : value);
  }
  getRequestHostname(request) {
    return request.hostname;
  }
  getRequestMethod(request) {
    return request.method;
  }
  getRequestUrl(request) {
    return request.url;
  }
  getType() {
    return "cloudflare-workers";
  }
  initHttpServer() {
    this.httpServer = { address: () => null, once: () => undefined, removeListener: () => undefined };
  }
  close() {}
  listen() {
    throw new Error("The edge adapter does not listen; the Worker's fetch handler calls handle().");
  }
  useStaticAssets() {}
  setViewEngine() {}
  render(response) {
    response.status(500).send({ error: { code: "internal", message: "Views are not supported." } });
  }
  setErrorHandler() {}
  setNotFoundHandler() {}
  registerParserMiddleware() {}
  enableCors() {}
  applyVersionFilter(handler) {
    return handler;
  }
}

async function readBody(request) {
  if (request.method === "GET" || request.method === "HEAD" || !request.body) return undefined;
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  const length = Number(request.headers.get("content-length") ?? "0");
  if (type.includes("application/json")) {
    if (length > MAX_JSON_BODY) throw Object.assign(new Error("Request body is too large."), { status: 413, code: "request.too_large" });
    const text = await request.text();
    if (text.length > MAX_JSON_BODY) throw Object.assign(new Error("Request body is too large."), { status: 413, code: "request.too_large" });
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      throw Object.assign(new Error("Body is not valid JSON."), { status: 400, code: "request.invalid" });
    }
  }
  // Uploads go browser → R2 with presigned URLs, never through the Worker.
  if (length > MAX_JSON_BODY) throw Object.assign(new Error("Request body is too large."), { status: 413, code: "request.too_large" });
  const buf = await request.arrayBuffer();
  return buf.byteLength ? new Uint8Array(buf) : undefined;
}
