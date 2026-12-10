/**
 * The article editorial workflow, as pure domain rules (no SQL, no HTTP, no Nest).
 *
 * Two separate facts describe an article:
 *   - `status`: the state of the WORKING COPY editors see;
 *   - `isLive`: whether a published snapshot is currently served to the public.
 *
 *   draft → in_review → (changes_requested → in_review)* → approved → scheduled → published
 *   approved → published (publish now)
 *   editing an approved or published article returns its working copy to draft (needs review
 *   again) while the live snapshot, if any, stays public until the new version is published
 *   unpublish: removes the live snapshot (any non-archived state, only when live)
 *   archive: any non-archived state → archived (also takes it off the site); restore → draft
 *
 * Every move needs a specific permission. Use cases call `planTransition()` and persist only what
 * it returns, so no endpoint can set an arbitrary status.
 */

export const ARTICLE_STATUSES = ["draft", "in_review", "changes_requested", "approved", "scheduled", "published", "archived"] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export type ArticleAction = "submit" | "request_changes" | "approve" | "schedule" | "unschedule" | "publish" | "unpublish" | "archive" | "restore";

const NOT_ARCHIVED: readonly ArticleStatus[] = ["draft", "in_review", "changes_requested", "approved", "scheduled", "published"];

interface Rule {
  from: readonly ArticleStatus[];
  /** Target status; `null` keeps the current one (unpublish of a non-published working copy). */
  to: ArticleStatus | null;
  /** The permission key (`action:resource`) the actor must hold. */
  permission: string;
  requiresLive?: boolean;
}

const RULES: Record<ArticleAction, Rule> = {
  submit: { from: ["draft", "changes_requested"], to: "in_review", permission: "submit:mfm_article" },
  request_changes: { from: ["in_review"], to: "changes_requested", permission: "review:mfm_article" },
  approve: { from: ["in_review"], to: "approved", permission: "review:mfm_article" },
  schedule: { from: ["approved"], to: "scheduled", permission: "schedule:mfm_article" },
  unschedule: { from: ["scheduled"], to: "approved", permission: "schedule:mfm_article" },
  publish: { from: ["approved", "scheduled"], to: "published", permission: "publish:mfm_article" },
  unpublish: { from: NOT_ARCHIVED, to: null, permission: "publish:mfm_article", requiresLive: true },
  archive: { from: NOT_ARCHIVED, to: "archived", permission: "delete:mfm_article" },
  restore: { from: ["archived"], to: "draft", permission: "delete:mfm_article" },
};

export interface TransitionInput {
  action: ArticleAction;
  current: ArticleStatus;
  /** Whether a published snapshot is currently public. */
  isLive?: boolean;
  /** Permission check for the actor in this organization (wildcards already resolved). */
  can: (permission: string) => boolean;
  /** Required for `schedule`; must be in the future relative to `now`. */
  scheduledAt?: Date | null;
  now: Date;
  /** Required when requesting changes, so the author knows what to fix. */
  note?: string | null;
}

export type TransitionErrorCode = "forbidden" | "invalid_transition" | "schedule_in_past" | "schedule_required" | "note_required" | "not_live";

export type TransitionPlan =
  | { ok: true; noop: false; from: ArticleStatus; to: ArticleStatus; scheduledAt: Date | null; takeOffline: boolean; goLive: boolean }
  | { ok: true; noop: true; from: ArticleStatus; to: ArticleStatus }
  | { ok: false; code: TransitionErrorCode; message: string };

const words = (s: string) => s.replace(/_/g, " ");

export function planTransition(input: TransitionInput): TransitionPlan {
  const rule = RULES[input.action];
  if (!input.can(rule.permission)) return { ok: false, code: "forbidden", message: `Requires ${rule.permission}` };
  // Idempotent publish: publishing what is already published and live changes nothing.
  if (input.action === "publish" && input.current === "published" && input.isLive) {
    return { ok: true, noop: true, from: "published", to: "published" };
  }
  if (!rule.from.includes(input.current)) {
    return { ok: false, code: "invalid_transition", message: `Cannot ${words(input.action)} an article that is ${words(input.current)}` };
  }
  if (rule.requiresLive && !input.isLive) return { ok: false, code: "not_live", message: "This article is not on the website" };
  if (input.action === "request_changes" && !input.note?.trim()) return { ok: false, code: "note_required", message: "Explain what needs to change" };

  let scheduledAt: Date | null = null;
  if (input.action === "schedule") {
    if (!input.scheduledAt) return { ok: false, code: "schedule_required", message: "Pick a publication date" };
    if (input.scheduledAt.getTime() <= input.now.getTime()) return { ok: false, code: "schedule_in_past", message: "The publication date must be in the future" };
    scheduledAt = input.scheduledAt;
  }
  const to = rule.to ?? (input.current === "published" ? "draft" : input.current);
  return {
    ok: true,
    noop: false,
    from: input.current,
    to,
    scheduledAt,
    goLive: input.action === "publish",
    takeOffline: input.action === "unpublish" || input.action === "archive",
  };
}

/** Actions the actor may take right now: drives the dashboard's buttons (never trusted by the API). */
export function availableActions(current: ArticleStatus, can: (permission: string) => boolean, isLive = false): ArticleAction[] {
  return (Object.keys(RULES) as ArticleAction[]).filter((a) => {
    const r = RULES[a];
    return r.from.includes(current) && can(r.permission) && (!r.requiresLive || isLive);
  });
}

/** Whether the working copy may be edited in place. In review and scheduled copies are frozen. */
export function isEditable(status: ArticleStatus): boolean {
  return status === "draft" || status === "changes_requested" || status === "approved" || status === "published";
}

/** Status after an edit: approved or published working copies need review again. */
export function statusAfterEdit(status: ArticleStatus): ArticleStatus {
  return status === "approved" || status === "published" ? "draft" : status;
}
