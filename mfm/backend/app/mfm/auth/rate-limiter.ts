import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { Clock } from "@core/kernel/clock.js";
import { currentExecutor, unitOfWork } from "@core/kernel/db/db.js";
import { AppError } from "@core/kernel/errors.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { CLOCK } from "@core/kernel/tokens.js";

export interface RateRule {
  /** What is limited, e.g. "login:email". Part of the hashed key. */
  scope: string;
  limit: number;
  windowSeconds: number;
}

/** The store behind rate limits. Postgres today; a Cloudflare Rate Limiting binding or Durable Object can implement it on Workers. */
export interface RateLimitStore {
  /** Count one hit and return the count in the current window. */
  hit(key: string, windowStart: Date): Promise<number>;
  prune(before: Date): Promise<number>;
}

export const RATE_LIMIT_STORE = Symbol("mfm.rateLimitStore");

/** Atomic fixed-window counter in mfm_rate_limits, as auric_system. One round trip per hit. */
@Injectable()
export class PostgresRateLimitStore implements RateLimitStore {
  hit(key: string, windowStart: Date): Promise<number> {
    return runAsSystem(() =>
      unitOfWork.transaction(async () => {
        const r = await sql<{ count: number }>`
          INSERT INTO mfm_rate_limits (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
          ON CONFLICT (key) DO UPDATE SET
            count = CASE WHEN mfm_rate_limits.window_start = EXCLUDED.window_start THEN mfm_rate_limits.count + 1 ELSE 1 END,
            window_start = EXCLUDED.window_start
          RETURNING count`.execute(currentExecutor());
        return r.rows[0]!.count;
      }),
    );
  }

  prune(before: Date): Promise<number> {
    return runAsSystem(() =>
      unitOfWork.transaction(async () => {
        const r = await sql`DELETE FROM mfm_rate_limits WHERE window_start < ${before}`.execute(currentExecutor());
        return Number(r.numAffectedRows ?? 0);
      }),
    );
  }
}

export const TooManyRequests = (retryAfterSeconds: number) =>
  new AppError({
    code: "mfm.rate_limited",
    message: "Too many attempts. Please wait a moment and try again.",
    kind: "rate_limited",
    details: { retryAfterSeconds },
  });

/**
 * Application-level rate limiting (layer 2 of 3; Cloudflare's edge rules are layer 1). Limits are
 * counted per scope and subject (an email, an IP), stored hashed, and enforced before any
 * expensive work such as password hashing.
 */
@Injectable()
export class RateLimiter {
  constructor(
    @Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Throws a 429 error when any rule is over its limit. Subjects that are empty are skipped. */
  async enforce(checks: { rule: RateRule; subject: string | null | undefined }[]): Promise<void> {
    const now = this.clock.now().getTime();
    for (const { rule, subject } of checks) {
      if (!subject) continue;
      const windowMs = rule.windowSeconds * 1000;
      const start = Math.floor(now / windowMs) * windowMs;
      const key = createHash("sha256").update(`${rule.scope}:${subject.trim().toLowerCase()}`).digest("hex");
      const count = await this.store.hit(key, new Date(start));
      if (count > rule.limit) throw TooManyRequests(Math.max(1, Math.ceil((start + windowMs - now) / 1000)));
    }
  }

  prune(olderThanHours = 24): Promise<number> {
    return this.store.prune(new Date(this.clock.now().getTime() - olderThanHours * 3_600_000));
  }
}

/** The limits MFM applies. Tuned for a small editorial team; adjust here, not at call sites. */
export const RULES = {
  loginByIp: { scope: "login:ip", limit: 30, windowSeconds: 15 * 60 },
  loginByEmail: { scope: "login:email", limit: 8, windowSeconds: 15 * 60 },
  refreshByIp: { scope: "refresh:ip", limit: 120, windowSeconds: 60 },
  forgotByEmail: { scope: "forgot:email", limit: 3, windowSeconds: 60 * 60 },
  forgotByIp: { scope: "forgot:ip", limit: 10, windowSeconds: 60 * 60 },
  resetByIp: { scope: "reset:ip", limit: 10, windowSeconds: 15 * 60 },
  uploadByUser: { scope: "upload:user", limit: 60, windowSeconds: 60 * 60 },
  /** Anonymous website reads. Generous: a CDN absorbs normal traffic; this stops cache-busting floods. */
  publicByIp: { scope: "public:ip", limit: 600, windowSeconds: 60 },
} satisfies Record<string, RateRule>;
