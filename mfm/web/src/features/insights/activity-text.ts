import type { ActivityEntry } from "@/lib/types";

const VERBS: Record<string, string> = {
  "mfm.article.created": "created an article",
  "mfm.article.updated": "edited an article",
  "mfm.article.submit": "submitted an article for review",
  "mfm.article.request_changes": "requested changes on an article",
  "mfm.article.approve": "approved an article",
  "mfm.article.schedule": "scheduled an article",
  "mfm.article.unschedule": "unscheduled an article",
  "mfm.article.published": "published an article",
  "mfm.article.unpublish": "took an article off the website",
  "mfm.article.archive": "archived an article",
  "mfm.article.restore": "restored an article",
  "mfm.article.deleted": "deleted an article",
  "mfm.article.revision_restored": "restored an earlier version of an article",
  "mfm.page.created": "created a page",
  "mfm.page.updated": "edited a page",
  "mfm.page.sections_updated": "edited a page’s sections",
  "mfm.page.published": "published a page",
  "mfm.page.schedule": "scheduled a page",
  "mfm.page.unschedule": "unscheduled a page",
  "mfm.page.unpublish": "took a page off the website",
  "mfm.page.archive": "archived a page",
  "mfm.page.restore": "restored a page",
  "mfm.page.revision_restored": "restored an earlier version of a page",
  "mfm.media.uploaded": "uploaded media",
  "mfm.media.updated": "edited media details",
  "mfm.media.deleted": "deleted media",
  "mfm.category.created": "created a category",
  "mfm.category.updated": "edited a category",
  "mfm.category.deleted": "deleted a category",
  "mfm.tag.created": "created a tag",
  "mfm.tag.updated": "edited a tag",
  "mfm.tag.deleted": "deleted a tag",
  "mfm.settings.updated": "changed workspace settings",
};

export function describeActivity(e: ActivityEntry, who: (id: string | null) => string): string {
  const actor = e.actorType === "system" ? "The scheduler" : who(e.actorId);
  return `${actor} ${VERBS[e.action] ?? e.action.replace(/^mfm\./, "").replace(/[._]/g, " ")}`;
}

export function activityHref(e: ActivityEntry): string | null {
  if (!e.resourceId) return null;
  if (e.resourceType === "mfm_article") return `/articles/${e.resourceId}`;
  if (e.resourceType === "mfm_page") return `/pages/${e.resourceId}`;
  if (e.resourceType === "mfm_media") return `/media`;
  return null;
}
