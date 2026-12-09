import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import type { AuricConfig } from "@core/kernel/config.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import { moduleLogger } from "@core/kernel/logging/logger.js";
import { CONFIG, NOTIFICATION_PROVIDER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { INotificationProvider } from "@core/contracts/index.js";

const log = moduleLogger("workspace-notifier");

export interface WorkspaceNotice {
  type: string;
  title: string;
  body: string;
  /** Where the notification leads in the web app, as a hash route, e.g. `#/tasks/wtk_…`. */
  link?: string;
}

/**
 * Workspace events -> Core notifications (in-app always; email too when SMTP is configured). Runs after the action's
 * own transaction has committed, in its own system transaction, and never fails the action: a notification that
 * cannot be written is logged, not thrown. Recipients are always people the action already concerns (the assignee,
 * the project's managers, the client's users), computed by the caller from rows it was allowed to read.
 */
@Injectable()
export class Notifier {
  constructor(
    @Inject(NOTIFICATION_PROVIDER) private readonly provider: INotificationProvider,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CONFIG) private readonly config: AuricConfig,
  ) {}

  /** True when an SMTP transport is configured, so email is really sent (otherwise Core only logs it). */
  get emailConfigured(): boolean {
    return !!this.config.smtpUrl;
  }

  /** The web app's absolute URL for a hash route, for emails. */
  url(link: string): string {
    return `${this.config.appUrl.replace(/\/$/, "")}/${link.replace(/^\//, "")}`;
  }

  async notify(userIds: (string | null | undefined)[], notice: WorkspaceNotice, exceptUserId?: string): Promise<void> {
    const recipients = [...new Set(userIds.filter((u): u is string => !!u && u !== exceptUserId))];
    for (const userId of recipients) {
      try {
        await runAsSystem(() =>
          this.uow.transaction(() =>
            this.provider.send({
              userId,
              type: notice.type,
              title: notice.title,
              body: notice.link && this.emailConfigured ? `${notice.body}\n\n${this.url(notice.link)}` : notice.body,
              data: notice.link ? { link: notice.link } : {},
              channels: this.emailConfigured ? ["in_app", "email"] : ["in_app"],
            }),
          ),
        );
      } catch (e) {
        log.warn({ err: (e as Error).message, userId, type: notice.type }, "workspace notification not written");
      }
    }
  }

  /** Email only (an invitation goes to someone who cannot sign in yet). Returns whether it was really queued. */
  async email(userId: string, title: string, body: string): Promise<boolean> {
    if (!this.emailConfigured) return false;
    try {
      await runAsSystem(() => this.uow.transaction(() => this.provider.send({ userId, type: "workspace.invitation", title, body, channels: ["email"] })));
      return true;
    } catch (e) {
      log.warn({ err: (e as Error).message, userId }, "invitation email not queued");
      return false;
    }
  }
}
