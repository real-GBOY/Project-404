import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { RateLimiter } from "@mfm/mfm/auth/rate-limiter.js";
import { PublishingScheduler } from "./scheduler.js";

const log = moduleLogger("mfm-scheduler-runner");

/**
 * Runs the publishing scheduler on a timer, for the Node deployment only. Off unless
 * MFM_SCHEDULER_INTERVAL_MS is set (e.g. 60000). On Cloudflare Workers there are no long-lived
 * timers; the Cron Trigger calls PublishingScheduler.runDue() directly (Phase 6).
 */
@Injectable()
export class SchedulerRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly scheduler: PublishingScheduler,
    private readonly limiter: RateLimiter,
  ) {}

  onApplicationBootstrap(): void {
    const ms = Number(process.env.MFM_SCHEDULER_INTERVAL_MS ?? 0);
    if (!Number.isFinite(ms) || ms < 10_000) return;
    this.timer = setInterval(() => void this.tick(), ms);
    this.timer.unref?.();
    log.info({ intervalMs: ms }, "MFM publishing scheduler started");
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return; // never overlap runs in one process
    this.running = true;
    try {
      await this.scheduler.runDue();
      await this.limiter.prune();
    } catch (err) {
      log.error({ err }, "scheduled publishing run failed");
    } finally {
      this.running = false;
    }
  }
}
