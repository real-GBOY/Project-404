import { describe, expect, it } from "vitest";
import { availableActions, isEditable, planTransition, statusAfterEdit, type ArticleAction, type ArticleStatus } from "@mfm/mfm/articles/domain/workflow.js";
import { MFM_ROLES } from "@mfm/mfm/shared/roles.js";

const now = new Date("2026-12-01T10:00:00Z");
const roleCan = (key: string) => {
  const perms = new Set(MFM_ROLES.find((r) => r.key === key)!.permissionKeys);
  return (p: string) => perms.has(p);
};
const plan = (action: ArticleAction, current: ArticleStatus, role: string, extra: Partial<Parameters<typeof planTransition>[0]> = {}) =>
  planTransition({ action, current, can: roleCan(role), now, ...extra });

describe("article workflow", () => {
  it("runs the full editorial path with the right role at each step", () => {
    expect(plan("submit", "draft", "mfm_author")).toMatchObject({ ok: true, to: "in_review" });
    expect(plan("request_changes", "in_review", "mfm_reviewer", { note: "Tighten the intro" })).toMatchObject({ ok: true, to: "changes_requested" });
    expect(plan("submit", "changes_requested", "mfm_author")).toMatchObject({ ok: true, to: "in_review" });
    expect(plan("approve", "in_review", "mfm_reviewer")).toMatchObject({ ok: true, to: "approved" });
    const at = new Date("2026-12-02T09:00:00Z");
    expect(plan("schedule", "approved", "mfm_managing_editor", { scheduledAt: at })).toMatchObject({ ok: true, noop: false, from: "approved", to: "scheduled", scheduledAt: at, goLive: false });
    expect(plan("publish", "scheduled", "mfm_managing_editor")).toMatchObject({ ok: true, to: "published" });
  });

  it("forbids each step to roles without its permission", () => {
    expect(plan("approve", "in_review", "mfm_author")).toMatchObject({ ok: false, code: "forbidden" });
    expect(plan("approve", "in_review", "mfm_editor")).toMatchObject({ ok: false, code: "forbidden" });
    expect(plan("publish", "approved", "mfm_editor")).toMatchObject({ ok: false, code: "forbidden" });
    expect(plan("publish", "approved", "mfm_reviewer")).toMatchObject({ ok: false, code: "forbidden" });
    expect(plan("schedule", "approved", "mfm_author", { scheduledAt: new Date("2027-01-01") })).toMatchObject({ ok: false, code: "forbidden" });
    expect(plan("submit", "draft", "mfm_viewer")).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("rejects transitions that skip the workflow", () => {
    expect(plan("publish", "draft", "mfm_owner")).toMatchObject({ ok: false, code: "invalid_transition" });
    expect(plan("publish", "in_review", "mfm_owner")).toMatchObject({ ok: false, code: "invalid_transition" });
    expect(plan("publish", "changes_requested", "mfm_owner")).toMatchObject({ ok: false, code: "invalid_transition" });
    expect(plan("approve", "draft", "mfm_owner")).toMatchObject({ ok: false, code: "invalid_transition" });
    expect(plan("schedule", "draft", "mfm_owner", { scheduledAt: new Date("2027-01-01") })).toMatchObject({ ok: false, code: "invalid_transition" });
    expect(plan("submit", "archived", "mfm_owner")).toMatchObject({ ok: false, code: "invalid_transition" });
  });

  it("treats publishing an already-published article as an idempotent no-op", () => {
    expect(plan("publish", "published", "mfm_managing_editor", { isLive: true })).toEqual({ ok: true, noop: true, from: "published", to: "published" });
    // ...but the permission check still comes first.
    expect(plan("publish", "published", "mfm_author", { isLive: true })).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("goes live only on publish, and offline only on unpublish or archive", () => {
    expect(plan("publish", "approved", "mfm_owner")).toMatchObject({ ok: true, goLive: true, takeOffline: false });
    expect(plan("approve", "in_review", "mfm_owner")).toMatchObject({ ok: true, goLive: false, takeOffline: false });
    expect(plan("unpublish", "published", "mfm_owner", { isLive: true })).toMatchObject({ ok: true, to: "draft", takeOffline: true });
    // A live article whose working copy is being edited can be taken down without losing the edits.
    expect(plan("unpublish", "in_review", "mfm_owner", { isLive: true })).toMatchObject({ ok: true, to: "in_review", takeOffline: true });
    expect(plan("unpublish", "draft", "mfm_owner", { isLive: false })).toMatchObject({ ok: false, code: "not_live" });
    expect(plan("archive", "published", "mfm_owner", { isLive: true })).toMatchObject({ ok: true, to: "archived", takeOffline: true });
  });

  it("sends edited approved or published copies back to draft", () => {
    expect(statusAfterEdit("approved")).toBe("draft");
    expect(statusAfterEdit("published")).toBe("draft");
    expect(statusAfterEdit("changes_requested")).toBe("changes_requested");
    expect(isEditable("in_review")).toBe(false);
    expect(isEditable("scheduled")).toBe(false);
    expect(isEditable("archived")).toBe(false);
    expect(isEditable("published")).toBe(true);
  });

  it("validates scheduling dates and review notes", () => {
    expect(plan("schedule", "approved", "mfm_owner")).toMatchObject({ ok: false, code: "schedule_required" });
    expect(plan("schedule", "approved", "mfm_owner", { scheduledAt: new Date("2026-12-01T09:59:59Z") })).toMatchObject({ ok: false, code: "schedule_in_past" });
    expect(plan("schedule", "approved", "mfm_owner", { scheduledAt: now })).toMatchObject({ ok: false, code: "schedule_in_past" });
    expect(plan("request_changes", "in_review", "mfm_reviewer", { note: "   " })).toMatchObject({ ok: false, code: "note_required" });
  });

  it("lists only the actions a role may take now", () => {
    expect(availableActions("draft", roleCan("mfm_author")).sort()).toEqual(["submit"]);
    expect(availableActions("in_review", roleCan("mfm_reviewer")).sort()).toEqual(["approve", "request_changes"]);
    expect(availableActions("approved", roleCan("mfm_managing_editor")).sort()).toEqual(["archive", "publish", "schedule"]);
    expect(availableActions("published", roleCan("mfm_viewer"), true)).toEqual([]);
    expect(availableActions("published", roleCan("mfm_managing_editor"), true).sort()).toEqual(["archive", "unpublish"]);
  });
});
