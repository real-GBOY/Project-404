/**
 * The article editorial workflow, as pure domain rules (no SQL, no HTTP, no Nest).
 *
 *   draft → in_review → (changes_requested → in_review)* → approved → scheduled → published
 *   approved → published (publish now)        published → archived / draft (unpublish)
 *   any non-archived state → archived          archived → draft (restore)
 *
 * Every move needs a specific permission. Use cases call `planTransition()` and persist only what
 * it returns, so no endpoint can set an arbitrary status. Editing published content does not move
 * the status: the public keeps seeing the published snapshot until the article is re-published.
 */

export const ARTICLE_STATUSES = [
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "scheduled",
  "published",
  "archived",
] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export type ArticleAction =
  | "submit"
  | "request_changes"
  | "approve"
  | "schedule"
  | "unschedule"
  | "publish"
  | "unpublish"
  | "archive"
  | "restore";

interface Rule {
  from: readonly ArticleStatus[];
  to: ArticleStatus;
  /** The permission key (`action:resource`) the actor must hold. */
  permission: string;
}

const RULES: Record<ArticleAction, Rule> = {
  submit: { from: ["draft", "changes_requested"], to: "in_review", permission: "submit:mfm_article" },
  request_changes: { from: ["in_review"], to: "changes_requested", permission: "review:mfm_article" },
  approve: { from: ["in_review"], to: "approved", permission: "review:mfm_article" },
  schedule: { from: ["approved"], to: "scheduled", permission: "schedule:mfm_article" },
  unschedule: { from: ["scheduled"], to: "approved", permission: "schedule:mfm_article" },
  // Publishing is idempotent at the use-case level: publishing a published article is a no-op,
  // not an error (see planTransition).
  publish: { from: ["approved", "scheduled"], to: "published", permission: "publish:mfm_article" },
  unpublish: { from: ["published"], to: "draft", permission: "publish:mfm_article" },
  archive: {
    from: ["draft", "in_review", "changes_requested", "approved", "scheduled", "published"],
    to: "archived",
    permission: "delete:mfm_article",
  },
  restore: { from: ["archived"], to: "draft", permission: "delete:mfm_article" },
};

export interface TransitionInput {
  action: ArticleAction;
  current: ArticleStatus;
  /** Permission keys the actor holds in this organization (wildcards already resolved by Core). */
  can: (permission: string) => boolean;
  /** Required for `schedule`; must be in the future relative to `now`. */
  scheduledAt?: Date | null;
  now: Date;
  /** Note required when requesting changes, so the author knows what to fix. */
  note?: string | null;
}

export type TransitionPlan =
  | { ok: true; noop: false; from: ArticleStatus; to: ArticleStatus; scheduledAt: Date | null }
  | { ok: true; noop: true; from: ArticleStatus; to: ArticleStatus }
  | { ok: false; code: "forbidden" | "invalid_transition" | "schedule_in_past" | "schedule_required" | "note_required"; message: string };

export function planTransition(input: TransitionInput): TransitionPlan {
  const rule = RULES[input.action];
  if (!input.can(rule.permission)) {
    return { ok: false, code: "forbidden", message: `Requires ${rule.permission}` };
  }
  if (input.action === "publish" && input.current === "published") {
    return { ok: true, noop: true, from: "published", to: "published" };
  }
  if (!rule.from.includes(input.current)) {
    return {
      ok: false,
      code: "invalid_transition",
      message: `Cannot ${input.action.replace("_", " ")} an article that is ${input.current.replace("_", " ")}`,
    };
  }
  if (input.action === "request_changes" && !input.note?.trim()) {
    return { ok: false, code: "note_required", message: "Explain what needs to change" };
  }
  let scheduledAt: Date | null = null;
  if (input.action === "schedule") {
    if (!input.scheduledAt) return { ok: false, code: "schedule_required", message: "Pick a publication date" };
    if (input.scheduledAt.getTime() <= input.now.getTime()) {
      return { ok: false, code: "schedule_in_past", message: "The publication date must be in the future" };
    }
    scheduledAt = input.scheduledAt;
  }
  return { ok: true, noop: false, from: input.current, to: rule.to, scheduledAt };
}

/** Actions the actor may take right now: drives which buttons the dashboard shows (never trusted by the API). */
export function availableActions(current: ArticleStatus, can: (permission: string) => boolean): ArticleAction[] {
  return (Object.keys(RULES) as ArticleAction[]).filter(
    (a) => RULES[a].from.includes(current) && can(RULES[a].permission),
  );
}

/** Statuses whose content may be edited in place (published edits wait for re-publish; archived is frozen). */
export function isEditable(status: ArticleStatus): boolean {
  return status !== "archived" && status !== "in_review" && status !== "scheduled";
}
