/** Shapes the MFM API returns (mirrors mfm/backend app/mfm/**). */

export type Locale = "en" | "ar";
export type ArticleStatus = "draft" | "in_review" | "changes_requested" | "approved" | "scheduled" | "published" | "archived";
export type ArticleAction = "submit" | "request_changes" | "approve" | "schedule" | "unschedule" | "publish" | "unpublish" | "archive" | "restore";

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ArticleListItem {
  id: string;
  internalTitle: string;
  status: ArticleStatus;
  isLive: boolean;
  authorId: string;
  categoryId: string | null;
  featured: boolean;
  titles: Partial<Record<Locale, string>>;
  scheduledAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface RichDoc {
  type: "doc";
  content: unknown[];
}

export interface ArticleLocale {
  title: string;
  slug: string;
  excerpt: string | null;
  body: RichDoc;
  readingMinutes: number;
  seoTitle: string | null;
  seoDescription: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogMediaId: string | null;
  canonicalUrl: string | null;
  robots: string;
}

export interface ArticleDetail {
  id: string;
  internalTitle: string;
  status: ArticleStatus;
  authorId: string;
  categoryId: string | null;
  featuredMediaId: string | null;
  featured: boolean;
  scheduledAt: string | null;
  publishedAt: string | null;
  publishedRevisionId: string | null;
  revisionCount: number;
  updatedAt: string;
  createdAt: string;
  isLive: boolean;
  hasUnpublishedChanges: boolean;
  canEdit: boolean;
  availableActions: ArticleAction[];
  content: {
    internalTitle: string;
    authorId: string;
    categoryId: string | null;
    featuredMediaId: string | null;
    featured: boolean;
    tagIds: string[];
    locales: Partial<Record<Locale, ArticleLocale>>;
  };
  history: { from: string; to: string; actorId: string | null; note: string | null; at: string }[];
}

export interface Revision {
  id: string;
  number: number;
  reason: string;
  editorId: string;
  createdAt: string;
}

export interface TermLocale {
  name: string;
  slug: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
}
export interface Category {
  id: string;
  mediaId: string | null;
  position: number;
  locales: Partial<Record<Locale, TermLocale>>;
  articleCount: number;
}
export interface Tag {
  id: string;
  locales: Partial<Record<Locale, TermLocale>>;
  articleCount: number;
}

export interface MediaItem {
  id: string;
  fileId: string;
  kind: "image" | "document";
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  altEn: string | null;
  altAr: string | null;
  captionEn: string | null;
  captionAr: string | null;
  attribution: string | null;
  folder: string;
  uploadedBy: string;
  createdAt: string;
  usageCount: number;
}

export interface PageListItem {
  id: string;
  key: string;
  internalTitle: string;
  status: "draft" | "scheduled" | "published" | "archived";
  isLive: boolean;
  titles: Partial<Record<Locale, string>>;
  slugs: Partial<Record<Locale, string>>;
  scheduledAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PageSection {
  id?: string;
  type: string;
  visible: boolean;
  variant: string;
  content: Record<string, unknown>;
}

export interface PageDetail {
  id: string;
  key: string;
  internalTitle: string;
  status: PageListItem["status"];
  scheduledAt: string | null;
  publishedAt: string | null;
  revisionCount: number;
  updatedAt: string;
  isLive: boolean;
  hasUnpublishedChanges: boolean;
  canEdit: boolean;
  availableActions: ("publish" | "schedule" | "unschedule" | "unpublish" | "archive" | "restore")[];
  content: {
    key: string;
    internalTitle: string;
    locales: Partial<Record<Locale, { title: string; slug: string; seoTitle: string | null; seoDescription: string | null; ogTitle: string | null; ogDescription: string | null; ogMediaId: string | null; canonicalUrl: string | null; robots: string }>>;
    sections: PageSection[];
  };
}

export interface Overview {
  articles: { live: number; drafts: number; awaitingReview: number; approved: number; scheduled: number; archived: number };
  awaitingReview: { id: string; internalTitle: string; authorId: string; updatedAt: string; title: string | null }[];
  upcoming: { id: string; internalTitle: string; scheduledAt: string | null; kind: "article" | "page" }[];
  recentArticles: { id: string; internalTitle: string; status: ArticleStatus; updatedAt: string; isLive: boolean }[];
  recentPages: { id: string; key: string; internalTitle: string; status: string; updatedAt: string }[];
  activity: ActivityEntry[];
  analytics: { connected: boolean; note: string };
}

export interface ActivityEntry {
  id: string;
  actorId: string | null;
  actorType: "user" | "system";
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown> | null;
  at: string;
}

export interface TeamMember {
  userId: string;
  email: string | null;
  displayName: string | null;
  status: string | null;
  joinedAt: string;
  roleKey: string | null;
  roleName: string | null;
}

export interface RoleInfo {
  key: string;
  name: string;
  description: string;
  permissions: string[];
}
