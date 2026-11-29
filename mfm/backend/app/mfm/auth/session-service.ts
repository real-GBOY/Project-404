import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AuricConfig } from "@core/kernel/config.js";
import { Forbidden, Unauthenticated } from "@core/kernel/errors.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { CONFIG, JWT_SERVICE, ORGANIZATION_PROVIDER, USER_PROVIDER } from "@core/kernel/tokens.js";
import type { IOrganizationProvider, IUserProvider } from "@core/contracts/index.js";
import { withContext } from "@core/kernel/logging/context.js";
import { permissionMatches } from "@core/rbac/domain/permission.js";
import { IdentityService } from "@core/identity/application/identity-service.js";
import type { JwtService } from "@core/identity/infrastructure/jwt-service.js";
import { RateLimiter, RULES } from "./rate-limiter.js";

const log = moduleLogger("mfm-session");

const email = z.string().trim().toLowerCase().email().max(254);
export const signInSchema = z.object({ email, password: z.string().min(1).max(200), organizationId: z.string().min(1).max(64).optional() }).strict();
export const switchOrgSchema = z.object({ organizationId: z.string().min(1).max(64).optional() }).strict();
export const forgotSchema = z.object({ email }).strict();
export const verifyEmailSchema = z.object({ token: z.string().min(10).max(500) }).strict();
export const resetSchema = z.object({ token: z.string().min(10).max(500), password: z.string().min(10).max(200) }).strict();
export type SignInBody = z.infer<typeof signInSchema>;

export interface SessionResult {
  accessToken: string;
  /** Seconds until the access token expires; the dashboard refreshes shortly before. */
  expiresIn: number;
  organizationId: string;
  permissions: string[];
  user?: { id: string; email: string; displayName: string | null; locale: string | null };
  organizations?: { organizationId: string; name: string; slug: string }[];
}

/** Returned instead of a session when the user belongs to several organizations and must pick one. */
export interface ChooseOrganization {
  chooseOrganization: true;
  organizations: { organizationId: string; name: string; slug: string }[];
}

/**
 * The MFM Workspace sign-in flow on top of Core Identity (no second identity system):
 *  1. rate-limit by IP and email before any password hashing;
 *  2. Core verifies the credentials and issues the token pair for the chosen organization;
 *  3. MFM checks the user may open the workspace in that organization (`read:mfm_dashboard`);
 *     if not, the just-issued refresh token is revoked and access is refused;
 *  4. the refresh token goes into the httpOnly cookie (by the controller), never into the body.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly identity: IdentityService,
    private readonly limiter: RateLimiter,
    @Inject(JWT_SERVICE) private readonly jwt: JwtService,
    @Inject(CONFIG) private readonly config: AuricConfig,
    @Inject(USER_PROVIDER) private readonly users: IUserProvider,
    @Inject(ORGANIZATION_PROVIDER) private readonly orgs: IOrganizationProvider,
  ) {}

  get refreshMaxAge(): number {
    return this.config.refreshTokenTtl;
  }

  async signIn(body: SignInBody, ip: string | null, userAgent?: string): Promise<{ session: SessionResult; refreshToken: string } | ChooseOrganization> {
    await this.limiter.enforce([
      { rule: RULES.loginByIp, subject: ip },
      { rule: RULES.loginByEmail, subject: body.email },
    ]);
    const res = await this.identity.login({ email: body.email, password: body.password, ...(body.organizationId ? { organizationId: body.organizationId } : {}), ...(userAgent ? { userAgent } : {}) });
    const orgs = res.organizations.map((o) => ({ organizationId: o.organizationId, name: o.name, slug: o.slug }));
    const claims = this.jwt.verifyAccessToken(res.tokens.accessToken);

    if (!claims.org) {
      await this.identity.logout(res.tokens.refreshToken).catch(() => undefined);
      if (!orgs.length) throw Forbidden("mfm.auth.no_workspace", "Your account is not part of any MFM workspace.");
      return { chooseOrganization: true, organizations: orgs };
    }
    if (!this.mayOpenWorkspace(claims.perms)) {
      await this.identity.logout(res.tokens.refreshToken).catch(() => undefined);
      log.warn({ userId: claims.sub, organizationId: claims.org }, "sign-in refused: no MFM workspace access");
      throw Forbidden("mfm.auth.no_access", "You do not have access to the MFM Workspace. Ask your workspace admin.");
    }
    return {
      refreshToken: res.tokens.refreshToken,
      session: {
        accessToken: res.tokens.accessToken,
        expiresIn: this.config.accessTokenTtl,
        organizationId: claims.org,
        permissions: claims.perms,
        user: { id: res.user.id, email: res.user.email, displayName: res.user.displayName ?? null, locale: res.user.locale ?? null },
        organizations: orgs,
      },
    };
  }

  /** Rotate the session (Core detects and punishes refresh-token reuse). Optionally switch organization. */
  async refresh(refreshToken: string | null, ip: string | null, organizationId?: string): Promise<{ session: SessionResult; refreshToken: string }> {
    await this.limiter.enforce([{ rule: RULES.refreshByIp, subject: ip }]);
    if (!refreshToken) throw Unauthenticated("mfm.auth.session_expired", "Your session has expired. Please sign in again.");
    const tokens = await this.identity.refresh(refreshToken, organizationId);
    const claims = this.jwt.verifyAccessToken(tokens.accessToken);
    if (!claims.org || !this.mayOpenWorkspace(claims.perms)) {
      await this.identity.logout(tokens.refreshToken).catch(() => undefined);
      throw Forbidden("mfm.auth.no_access", "You no longer have access to this MFM workspace.");
    }
    // Include who and where, so a page reload (which resumes through this endpoint) can show them.
    const user = await withContext({ userId: claims.sub }, () => this.users.getUser(claims.sub));
    const memberships = await withContext({ userId: claims.sub }, () => this.orgs.membershipsForUser(claims.sub));
    return {
      refreshToken: tokens.refreshToken,
      session: {
        accessToken: tokens.accessToken,
        expiresIn: this.config.accessTokenTtl,
        organizationId: claims.org,
        permissions: claims.perms,
        ...(user ? { user: { id: user.id, email: user.email, displayName: user.displayName ?? null, locale: user.locale ?? null } } : {}),
        organizations: memberships.map((o) => ({ organizationId: o.organizationId, name: o.name, slug: o.slug })),
      },
    };
  }

  async signOut(refreshToken: string | null): Promise<void> {
    if (refreshToken) await this.identity.logout(refreshToken).catch(() => undefined);
  }

  /** Always succeeds outwardly, so the response never reveals whether an account exists. */
  async forgotPassword(emailAddress: string, ip: string | null): Promise<void> {
    await this.limiter.enforce([
      { rule: RULES.forgotByIp, subject: ip },
      { rule: RULES.forgotByEmail, subject: emailAddress },
    ]);
    await this.identity.requestPasswordReset(emailAddress).catch((err) => log.warn({ err }, "password reset request failed"));
  }

  async resetPassword(token: string, password: string, ip: string | null): Promise<void> {
    await this.limiter.enforce([{ rule: RULES.resetByIp, subject: ip }]);
    await this.identity.resetPassword(token, password);
  }

  /** The link in Core's verification email (`/verify-email?token=…`) lands on the dashboard, which calls this. */
  async verifyEmail(token: string, ip: string | null): Promise<void> {
    await this.limiter.enforce([{ rule: RULES.resetByIp, subject: ip }]);
    await this.identity.verifyEmail(token);
  }

  private mayOpenWorkspace(perms: string[]): boolean {
    return perms.some((p) => permissionMatches(p, "read", "mfm_dashboard"));
  }
}
