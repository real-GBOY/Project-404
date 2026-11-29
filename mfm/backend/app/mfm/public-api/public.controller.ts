import { createHash } from "node:crypto";
import { Controller, Get, Param, Query, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ZodQuery } from "@core/http/zod.pipe.js";
import { RateLimiter, RULES } from "@mfm/mfm/auth/rate-limiter.js";
import type { Locale } from "@mfm/mfm/shared/schemas.js";
import { listArticlesQuery, localeQuery, PublicService, searchQuery, type ListArticlesQuery, type RequestOrigin, type SearchQuery } from "./public-service.js";

/**
 * Cache policy for public content. Browsers revalidate after a minute (cheap: ETag → 304);
 * a CDN in front (Cloudflare) may serve a copy for 5 minutes and keep serving a stale one
 * for a day while it refetches, so a publish shows up within minutes and an API outage
 * does not take the website down.
 */
const CONTENT_CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=86400, stale-if-error=86400";
/** Media redirects point at short-lived signed URLs, so they are cached briefly. */
const MEDIA_REDIRECT_CACHE = "public, max-age=60, s-maxage=60";
const MEDIA_BYTES_CACHE = "public, max-age=3600";
const MISS_CACHE = "public, max-age=30, s-maxage=30";

/**
 * The public content API for the MFM website: `GET /api/public/mfm/:site/...`.
 * Anonymous, read-only, published content only. No cookies are read or set, and CORS allows any
 * origin WITHOUT credentials (the content is public; the dashboard's credentialed CORS is untouched).
 */
@ApiTags("mfm · public")
@Controller("public/mfm/:site")
export class PublicController {
  constructor(
    private readonly content: PublicService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get()
  site(@Param("site") site: string, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.site(site));
  }

  @Get("articles")
  articles(@Param("site") site: string, @Query(ZodQuery(listArticlesQuery)) q: ListArticlesQuery, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.listArticles(site, q, origin(req)));
  }

  @Get("search")
  search(@Param("site") site: string, @Query(ZodQuery(searchQuery)) q: SearchQuery, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.search(site, q, origin(req)));
  }

  @Get("articles/:slug")
  article(@Param("site") site: string, @Param("slug") slug: string, @Query(ZodQuery(localeQuery)) q: { locale?: Locale }, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.article(site, slug, q.locale, origin(req)), (to) => `/api/public/mfm/${encodeURIComponent(site)}/articles/${encodeURIComponent(to.slug)}?locale=${to.locale}`);
  }

  @Get("pages")
  pages(@Param("site") site: string, @Query(ZodQuery(localeQuery)) q: { locale?: Locale }, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.listPages(site, q.locale));
  }

  @Get("pages/:keyOrSlug")
  page(@Param("site") site: string, @Param("keyOrSlug") keyOrSlug: string, @Query(ZodQuery(localeQuery)) q: { locale?: Locale }, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.page(site, keyOrSlug, q.locale, origin(req)), (to) => `/api/public/mfm/${encodeURIComponent(site)}/pages/${encodeURIComponent(to.slug)}?locale=${to.locale}`);
  }

  @Get("categories")
  categories(@Param("site") site: string, @Query(ZodQuery(localeQuery)) q: { locale?: Locale }, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.categories(site, q.locale, origin(req)));
  }

  @Get("tags")
  tags(@Param("site") site: string, @Query(ZodQuery(localeQuery)) q: { locale?: Locale }, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.tags(site, q.locale));
  }

  @Get("sitemap")
  sitemap(@Param("site") site: string, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.respond(req, reply, () => this.content.sitemap(site));
  }

  @Get("media/:id")
  async media(@Param("site") site: string, @Param("id") id: string, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    await this.limiter.enforce([{ rule: RULES.publicByIp, subject: req.ip }]);
    publicHeaders(reply);
    try {
      const file = await this.content.mediaFile(site, id);
      if (file.redirect) return reply.header("cache-control", MEDIA_REDIRECT_CACHE).redirect(file.redirect, 302);
      return reply
        .header("cache-control", MEDIA_BYTES_CACHE)
        .header("content-type", file.mimeType)
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
        .send(file.content as Buffer);
    } catch (err) {
      reply.header("cache-control", MISS_CACHE);
      throw err;
    }
  }

  /** JSON with a strong ETag; a matching If-None-Match gets an empty 304. */
  private async respond(req: FastifyRequest, reply: FastifyReply, load: () => Promise<unknown>, movedLocation?: (to: { locale: string; slug: string }) => string) {
    await this.limiter.enforce([{ rule: RULES.publicByIp, subject: req.ip }]);
    publicHeaders(reply);
    let data: unknown;
    try {
      data = await load();
    } catch (err) {
      reply.header("cache-control", MISS_CACHE);
      throw err;
    }
    // A slug that moved: 301 to the current one, with the new slug in the body for clients
    // that do not follow redirects (the website uses it to redirect its own visitor).
    if (movedLocation && data && typeof data === "object" && "movedTo" in data) {
      const to = (data as { movedTo: { locale: string; slug: string } }).movedTo;
      return reply.status(301).header("location", movedLocation(to)).header("cache-control", CONTENT_CACHE).header("content-type", "application/json; charset=utf-8").send(JSON.stringify(data));
    }
    const body = JSON.stringify(data);
    const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 32)}"`;
    reply.header("etag", etag).header("cache-control", CONTENT_CACHE);
    const inm = req.headers["if-none-match"];
    if (typeof inm === "string" && inm.split(",").some((t) => t.trim().replace(/^W\//, "") === etag)) return reply.status(304).send();
    return reply.header("content-type", "application/json; charset=utf-8").send(body);
  }
}

function publicHeaders(reply: FastifyReply): void {
  reply.header("access-control-allow-origin", "*");
  reply.removeHeader("access-control-allow-credentials");
  reply.header("vary", "Accept-Encoding");
  reply.header("x-robots-tag", "noindex"); // the API itself is not a page to index; the website is
}

/**
 * The API's public origin, for media URLs in responses. Set MFM_PUBLIC_API_URL in production
 * (e.g. https://api.mfm-pr.com); otherwise it is taken from the request.
 */
function origin(req: FastifyRequest): RequestOrigin {
  const configured = process.env.MFM_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (configured) return { apiBase: configured };
  return { apiBase: `${req.protocol}://${req.headers.host ?? "localhost"}` };
}
