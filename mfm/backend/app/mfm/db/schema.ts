import type { Json } from "../../../../../core/kernel/db/json.js";
import type { ColumnType } from "kysely";
export type Generated<T> =
  T extends ColumnType<infer S, infer I, infer U>
    ? ColumnType<S, I | undefined, U>
    : ColumnType<T, T | undefined, T>;
export type Timestamp = ColumnType<Date, Date | string, Date | string>;

export type mfm_article_locales = {
  organization_id: string;
  article_id: string;
  locale: string;
  title: string;
  slug: string;
  excerpt: string | null;
  body: Generated<unknown>;
  reading_minutes: Generated<number>;
  seo_title: string | null;
  seo_description: string | null;
  og_title: string | null;
  og_description: string | null;
  og_media_id: string | null;
  canonical_url: string | null;
  robots: Generated<string>;
  updated_at: Generated<Timestamp>;
};
export type mfm_article_revisions = {
  id: string;
  organization_id: string;
  article_id: string;
  number: number;
  reason: string;
  snapshot: unknown;
  editor_id: string;
  created_at: Generated<Timestamp>;
};
export type mfm_article_tags = {
  organization_id: string;
  article_id: string;
  tag_id: string;
};
export type mfm_article_transitions = {
  id: string;
  organization_id: string;
  article_id: string;
  from_status: string;
  to_status: string;
  actor_id: string | null;
  note: string | null;
  created_at: Generated<Timestamp>;
};
export type mfm_articles = {
  id: string;
  organization_id: string;
  internal_title: string;
  status: Generated<string>;
  author_id: string;
  category_id: string | null;
  featured_media_id: string | null;
  featured: Generated<boolean>;
  scheduled_at: Timestamp | null;
  published_at: Timestamp | null;
  published_revision_id: string | null;
  revision_count: Generated<number>;
  created_by: string;
  updated_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
};
export type mfm_categories = {
  id: string;
  organization_id: string;
  media_id: string | null;
  position: Generated<number>;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
};
export type mfm_category_locales = {
  organization_id: string;
  category_id: string;
  locale: string;
  name: string;
  slug: string;
  description: string | null;
  seo_title: string | null;
  seo_description: string | null;
  updated_at: Generated<Timestamp>;
};
export type mfm_media = {
  id: string;
  organization_id: string;
  file_id: string;
  kind: string;
  mime_type: string;
  byte_size: string;
  width: number | null;
  height: number | null;
  alt_en: string | null;
  alt_ar: string | null;
  caption_en: string | null;
  caption_ar: string | null;
  attribution: string | null;
  folder: Generated<string>;
  uploaded_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
};
export type mfm_media_usages = {
  organization_id: string;
  media_id: string;
  owner_type: string;
  owner_id: string;
  created_at: Generated<Timestamp>;
};
export type mfm_page_locales = {
  organization_id: string;
  page_id: string;
  locale: string;
  title: string;
  slug: string;
  seo_title: string | null;
  seo_description: string | null;
  og_title: string | null;
  og_description: string | null;
  og_media_id: string | null;
  canonical_url: string | null;
  robots: Generated<string>;
  updated_at: Generated<Timestamp>;
};
export type mfm_page_revisions = {
  id: string;
  organization_id: string;
  page_id: string;
  number: number;
  reason: string;
  snapshot: unknown;
  editor_id: string;
  created_at: Generated<Timestamp>;
};
export type mfm_page_sections = {
  id: string;
  organization_id: string;
  page_id: string;
  type: string;
  position: number;
  visible: Generated<boolean>;
  variant: Generated<string>;
  content: Generated<unknown>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type mfm_pages = {
  id: string;
  organization_id: string;
  key: string;
  internal_title: string;
  status: Generated<string>;
  scheduled_at: Timestamp | null;
  published_at: Timestamp | null;
  published_revision_id: string | null;
  revision_count: Generated<number>;
  created_by: string;
  updated_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
};
export type mfm_settings = {
  organization_id: string;
  default_locale: Generated<string>;
  site_url: string | null;
  settings: Generated<unknown>;
  updated_by: string | null;
  updated_at: Generated<Timestamp>;
};
export type mfm_tag_locales = {
  organization_id: string;
  tag_id: string;
  locale: string;
  name: string;
  slug: string;
  updated_at: Generated<Timestamp>;
};
export type mfm_tags = {
  id: string;
  organization_id: string;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
};
export type MfmTables = {
  mfm_article_locales: mfm_article_locales;
  mfm_article_revisions: mfm_article_revisions;
  mfm_article_tags: mfm_article_tags;
  mfm_article_transitions: mfm_article_transitions;
  mfm_articles: mfm_articles;
  mfm_categories: mfm_categories;
  mfm_category_locales: mfm_category_locales;
  mfm_media: mfm_media;
  mfm_media_usages: mfm_media_usages;
  mfm_page_locales: mfm_page_locales;
  mfm_page_revisions: mfm_page_revisions;
  mfm_page_sections: mfm_page_sections;
  mfm_pages: mfm_pages;
  mfm_settings: mfm_settings;
  mfm_tag_locales: mfm_tag_locales;
  mfm_tags: mfm_tags;
};
