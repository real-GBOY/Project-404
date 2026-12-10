import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AuricConfig } from "@core/kernel/config.js";
import { Forbidden } from "@core/kernel/errors.js";
import { CONFIG } from "@core/kernel/tokens.js";
import { CurrentUser } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { ZodBody } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { clearRefreshCookie, CSRF_HEADER, isAllowedOrigin, readCookie, REFRESH_COOKIE, refreshCookie } from "./session.js";
import { forgotSchema, resetSchema, verifyEmailSchema, SessionService, signInSchema, switchOrgSchema, type SignInBody } from "./session-service.js";

/**
 * MFM Workspace session endpoints. The dashboard uses only these: tokens never touch
 * localStorage, the refresh token never appears in a response body.
 */
@ApiTags("mfm · session")
@Controller("mfm/auth")
export class SessionController {
  constructor(
    private readonly sessions: SessionService,
    @Inject(CONFIG) private readonly config: AuricConfig,
  ) {}

  @Post("sign-in")
  @HttpCode(200)
  async signIn(@Body(ZodBody(signInSchema)) body: SignInBody, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    this.assertOrigin(req);
    const result = await this.sessions.signIn(body, req.ip ?? null, req.headers["user-agent"]);
    if ("chooseOrganization" in result) return result;
    reply.header("set-cookie", refreshCookie(result.refreshToken, this.sessions.refreshMaxAge));
    reply.header("cache-control", "no-store");
    return result.session;
  }

  @Post("refresh")
  @HttpCode(200)
  async refresh(@Body(ZodBody(switchOrgSchema)) body: { organizationId?: string }, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    this.assertCsrf(req);
    try {
      const result = await this.sessions.refresh(readCookie(req.headers.cookie, REFRESH_COOKIE), req.ip ?? null, body.organizationId);
      reply.header("set-cookie", refreshCookie(result.refreshToken, this.sessions.refreshMaxAge));
      reply.header("cache-control", "no-store");
      return result.session;
    } catch (err) {
      reply.header("set-cookie", clearRefreshCookie());
      throw err;
    }
  }

  @Post("sign-out")
  @HttpCode(204)
  async signOut(@Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    this.assertCsrf(req);
    await this.sessions.signOut(readCookie(req.headers.cookie, REFRESH_COOKIE));
    reply.header("set-cookie", clearRefreshCookie());
  }

  @Post("password/forgot")
  @HttpCode(204)
  async forgot(@Body(ZodBody(forgotSchema)) body: { email: string }, @Req() req: FastifyRequest) {
    this.assertOrigin(req);
    await this.sessions.forgotPassword(body.email, req.ip ?? null);
  }

  @Post("password/reset")
  @HttpCode(204)
  async reset(@Body(ZodBody(resetSchema)) body: { token: string; password: string }, @Req() req: FastifyRequest) {
    this.assertOrigin(req);
    await this.sessions.resetPassword(body.token, body.password, req.ip ?? null);
  }

  @Post("email/verify")
  @HttpCode(204)
  async verifyEmail(@Body(ZodBody(verifyEmailSchema)) body: { token: string }, @Req() req: FastifyRequest) {
    this.assertOrigin(req);
    await this.sessions.verifyEmail(body.token, req.ip ?? null);
  }

  /** Who am I in this workspace: drives the dashboard's permission-aware navigation. */
  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: Principal) {
    return { userId: user.userId, email: user.email, organizationId: user.organizationId, permissions: user.permissions };
  }

  private assertOrigin(req: FastifyRequest): void {
    if (!isAllowedOrigin(req.headers.origin, this.config)) throw Forbidden("mfm.auth.bad_origin", "This request did not come from the MFM Workspace.");
  }

  private assertCsrf(req: FastifyRequest): void {
    this.assertOrigin(req);
    if (req.headers[CSRF_HEADER] !== "1") throw Forbidden("mfm.auth.csrf", "Missing security header.");
  }
}
