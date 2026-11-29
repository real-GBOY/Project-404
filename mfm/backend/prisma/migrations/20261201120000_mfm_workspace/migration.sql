-- MFM Workspace product domain (mfm/backend/app/mfm/*): website CMS for MFM.
--
-- Same shape as Atlas's 20260914120000_realestate and Mizan's lawfirm migration:
--   * every table carries organization_id and is RLS-scoped (tenant_isolation, FORCEd);
--   * composite (organization_id, id) unique keys + composite FKs, so a child row tagged with
--     another tenant's id is rejected by the FK itself, not by application code;
--   * string-union CHECK constraints instead of Postgres enums (cheap to extend);
--   * auric_set_updated_at() triggers; revision/transition history is append-only.
-- auric_set_updated_at() and the auric_app / auric_system grants
-- (including DEFAULT PRIVILEGES for new tables) come from the copied Core baseline migrations.
--
-- User ids (author, editor, actor, ...) are plain TEXT with no FK to "users", following Core's
-- data-ownership rule: only Identity owns users; others keep a reference (docs/architecture.md).
--
-- Drafts vs. public content: editors always work on the live rows; PUBLISHING freezes a snapshot
-- into *_revisions and points published_revision_id at it. The public API serves only that
-- snapshot, so edits to a published article/page can never leak before they are re-published.
--
-- Hand-written; prisma/schema/mfm-*.prisma mirror these tables for the Prisma -> Kysely type
-- generator only.

-- ===========================================================================
-- Taxonomy: categories and tags (localized)
-- ===========================================================================
CREATE TABLE "mfm_categories" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "media_id"         TEXT,
  "position"         INTEGER NOT NULL DEFAULT 0,
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at"       TIMESTAMPTZ(6),
  CONSTRAINT "mfm_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_categories_org_id_uq" UNIQUE ("organization_id", "id")
);
CREATE INDEX "mfm_categories_org_idx" ON "mfm_categories" ("organization_id") WHERE "deleted_at" IS NULL;

CREATE TABLE "mfm_category_locales" (
  "organization_id"  TEXT NOT NULL,
  "category_id"      TEXT NOT NULL,
  "locale"           TEXT NOT NULL,
  "name"             TEXT NOT NULL,
  "slug"             TEXT NOT NULL,
  "description"      TEXT,
  "seo_title"        TEXT,
  "seo_description"  TEXT,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_category_locales_pkey" PRIMARY KEY ("category_id", "locale"),
  CONSTRAINT "mfm_category_locales_slug_uq" UNIQUE ("organization_id", "locale", "slug"),
  CONSTRAINT "mfm_category_locales_locale_check" CHECK ("locale" IN ('en', 'ar')),
  CONSTRAINT "mfm_category_locales_slug_check" CHECK ("slug" = lower("slug") AND "slug" ~ '^[[:alnum:]]+(-[[:alnum:]]+)*$' AND char_length("slug") <= 120),
  CONSTRAINT "mfm_category_locales_category_fk" FOREIGN KEY ("organization_id", "category_id")
    REFERENCES "mfm_categories" ("organization_id", "id") ON DELETE CASCADE
);

CREATE TABLE "mfm_tags" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at"       TIMESTAMPTZ(6),
  CONSTRAINT "mfm_tags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_tags_org_id_uq" UNIQUE ("organization_id", "id")
);
CREATE INDEX "mfm_tags_org_idx" ON "mfm_tags" ("organization_id") WHERE "deleted_at" IS NULL;

CREATE TABLE "mfm_tag_locales" (
  "organization_id"  TEXT NOT NULL,
  "tag_id"           TEXT NOT NULL,
  "locale"           TEXT NOT NULL,
  "name"             TEXT NOT NULL,
  "slug"             TEXT NOT NULL,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_tag_locales_pkey" PRIMARY KEY ("tag_id", "locale"),
  CONSTRAINT "mfm_tag_locales_slug_uq" UNIQUE ("organization_id", "locale", "slug"),
  CONSTRAINT "mfm_tag_locales_locale_check" CHECK ("locale" IN ('en', 'ar')),
  CONSTRAINT "mfm_tag_locales_slug_check" CHECK ("slug" = lower("slug") AND "slug" ~ '^[[:alnum:]]+(-[[:alnum:]]+)*$' AND char_length("slug") <= 120),
  CONSTRAINT "mfm_tag_locales_tag_fk" FOREIGN KEY ("organization_id", "tag_id")
    REFERENCES "mfm_tags" ("organization_id", "id") ON DELETE CASCADE
);

-- ===========================================================================
-- Media library: metadata over Core "files" (the bytes live in R2, never in Postgres)
-- ===========================================================================
CREATE TABLE "mfm_media" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "file_id"          TEXT NOT NULL,
  "kind"             TEXT NOT NULL,
  "mime_type"        TEXT NOT NULL,
  "byte_size"        BIGINT NOT NULL,
  "width"            INTEGER,
  "height"           INTEGER,
  "alt_en"           TEXT,
  "alt_ar"           TEXT,
  "caption_en"       TEXT,
  "caption_ar"       TEXT,
  "attribution"      TEXT,
  "folder"           TEXT NOT NULL DEFAULT '',
  "uploaded_by"      TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at"       TIMESTAMPTZ(6),
  CONSTRAINT "mfm_media_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_media_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "mfm_media_file_uq" UNIQUE ("file_id"),
  CONSTRAINT "mfm_media_kind_check" CHECK ("kind" IN ('image', 'document')),
  -- v1 allow-list. SVG is deliberately absent until a sanitizer is in place.
  CONSTRAINT "mfm_media_mime_check" CHECK ("mime_type" IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  CONSTRAINT "mfm_media_size_check" CHECK ("byte_size" > 0),
  CONSTRAINT "mfm_media_dims_check" CHECK (("width" IS NULL AND "height" IS NULL) OR ("width" > 0 AND "height" > 0)),
  CONSTRAINT "mfm_media_file_fk" FOREIGN KEY ("file_id") REFERENCES "files" ("id") ON DELETE RESTRICT
);
CREATE INDEX "mfm_media_org_created_idx" ON "mfm_media" ("organization_id", "created_at" DESC) WHERE "deleted_at" IS NULL;
CREATE INDEX "mfm_media_org_kind_idx" ON "mfm_media" ("organization_id", "kind") WHERE "deleted_at" IS NULL;

-- Core "files" has no (organization_id, id) key to reference compositely (and Core tables are not
-- altered from here), so tenant agreement between a media row and its file is enforced by trigger.
CREATE OR REPLACE FUNCTION mfm_media_same_tenant_file() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "files" f WHERE f."id" = NEW."file_id" AND f."organization_id" = NEW."organization_id"
  ) THEN
    RAISE EXCEPTION 'mfm_media.file_id must reference a file of the same organization'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER mfm_media_same_tenant_file BEFORE INSERT OR UPDATE OF "file_id", "organization_id" ON "mfm_media"
  FOR EACH ROW EXECUTE FUNCTION mfm_media_same_tenant_file();

ALTER TABLE "mfm_categories" ADD CONSTRAINT "mfm_categories_media_fk" FOREIGN KEY ("organization_id", "media_id")
  REFERENCES "mfm_media" ("organization_id", "id") ON DELETE NO ACTION;

-- ===========================================================================
-- Articles: editorial workflow, localized content, revisions, transitions
-- ===========================================================================
CREATE TABLE "mfm_articles" (
  "id"                     TEXT NOT NULL,
  "organization_id"        TEXT NOT NULL,
  "internal_title"         TEXT NOT NULL,
  "status"                 TEXT NOT NULL DEFAULT 'draft',
  "author_id"              TEXT NOT NULL,
  "category_id"            TEXT,
  "featured_media_id"      TEXT,
  "featured"               BOOLEAN NOT NULL DEFAULT false,
  "scheduled_at"           TIMESTAMPTZ(6),
  "published_at"           TIMESTAMPTZ(6),
  "published_revision_id"  TEXT,
  "revision_count"         INTEGER NOT NULL DEFAULT 0,
  "created_by"             TEXT NOT NULL,
  "updated_by"             TEXT NOT NULL,
  "created_at"             TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"             TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at"             TIMESTAMPTZ(6),
  CONSTRAINT "mfm_articles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_articles_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "mfm_articles_status_check" CHECK ("status" IN
    ('draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'published', 'archived')),
  CONSTRAINT "mfm_articles_scheduled_check" CHECK ("status" <> 'scheduled' OR "scheduled_at" IS NOT NULL),
  CONSTRAINT "mfm_articles_published_check" CHECK (
    "status" <> 'published' OR ("published_at" IS NOT NULL AND "published_revision_id" IS NOT NULL)),
  CONSTRAINT "mfm_articles_category_fk" FOREIGN KEY ("organization_id", "category_id")
    REFERENCES "mfm_categories" ("organization_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "mfm_articles_media_fk" FOREIGN KEY ("organization_id", "featured_media_id")
    REFERENCES "mfm_media" ("organization_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "mfm_articles_org_status_idx" ON "mfm_articles" ("organization_id", "status", "updated_at" DESC) WHERE "deleted_at" IS NULL;
CREATE INDEX "mfm_articles_org_published_idx" ON "mfm_articles" ("organization_id", "published_at" DESC) WHERE "status" = 'published' AND "deleted_at" IS NULL;
-- The scheduler's claim query: due scheduled rows across every tenant (runs as auric_system).
CREATE INDEX "mfm_articles_due_idx" ON "mfm_articles" ("scheduled_at") WHERE "status" = 'scheduled' AND "deleted_at" IS NULL;
CREATE INDEX "mfm_articles_org_author_idx" ON "mfm_articles" ("organization_id", "author_id") WHERE "deleted_at" IS NULL;

CREATE TABLE "mfm_article_locales" (
  "organization_id"  TEXT NOT NULL,
  "article_id"       TEXT NOT NULL,
  "locale"           TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "slug"             TEXT NOT NULL,
  "excerpt"          TEXT,
  -- Structured rich text (ProseMirror/TipTap JSON). Never stored as raw HTML.
  "body"             JSONB NOT NULL DEFAULT '{"type":"doc","content":[]}'::jsonb,
  "reading_minutes"  INTEGER NOT NULL DEFAULT 0,
  "seo_title"        TEXT,
  "seo_description"  TEXT,
  "og_title"         TEXT,
  "og_description"   TEXT,
  "og_media_id"      TEXT,
  "canonical_url"    TEXT,
  "robots"           TEXT NOT NULL DEFAULT 'index,follow',
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_article_locales_pkey" PRIMARY KEY ("article_id", "locale"),
  CONSTRAINT "mfm_article_locales_slug_uq" UNIQUE ("organization_id", "locale", "slug"),
  CONSTRAINT "mfm_article_locales_locale_check" CHECK ("locale" IN ('en', 'ar')),
  CONSTRAINT "mfm_article_locales_slug_check" CHECK ("slug" = lower("slug") AND "slug" ~ '^[[:alnum:]]+(-[[:alnum:]]+)*$' AND char_length("slug") <= 160),
  CONSTRAINT "mfm_article_locales_body_check" CHECK (jsonb_typeof("body") = 'object' AND "body" ->> 'type' = 'doc'),
  CONSTRAINT "mfm_article_locales_robots_check" CHECK ("robots" IN ('index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow')),
  CONSTRAINT "mfm_article_locales_reading_check" CHECK ("reading_minutes" >= 0),
  CONSTRAINT "mfm_article_locales_article_fk" FOREIGN KEY ("organization_id", "article_id")
    REFERENCES "mfm_articles" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "mfm_article_locales_og_media_fk" FOREIGN KEY ("organization_id", "og_media_id")
    REFERENCES "mfm_media" ("organization_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "mfm_article_tags" (
  "organization_id"  TEXT NOT NULL,
  "article_id"       TEXT NOT NULL,
  "tag_id"           TEXT NOT NULL,
  CONSTRAINT "mfm_article_tags_pkey" PRIMARY KEY ("article_id", "tag_id"),
  CONSTRAINT "mfm_article_tags_article_fk" FOREIGN KEY ("organization_id", "article_id")
    REFERENCES "mfm_articles" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "mfm_article_tags_tag_fk" FOREIGN KEY ("organization_id", "tag_id")
    REFERENCES "mfm_tags" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "mfm_article_tags_tag_idx" ON "mfm_article_tags" ("organization_id", "tag_id");

CREATE TABLE "mfm_article_revisions" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "article_id"       TEXT NOT NULL,
  "number"           INTEGER NOT NULL,
  "reason"           TEXT NOT NULL,
  "snapshot"         JSONB NOT NULL,
  "editor_id"        TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_article_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_article_revisions_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "mfm_article_revisions_number_uq" UNIQUE ("article_id", "number"),
  CONSTRAINT "mfm_article_revisions_reason_check" CHECK ("reason" IN ('save', 'submit', 'approve', 'publish', 'restore')),
  CONSTRAINT "mfm_article_revisions_article_fk" FOREIGN KEY ("organization_id", "article_id")
    REFERENCES "mfm_articles" ("organization_id", "id") ON DELETE CASCADE
);

ALTER TABLE "mfm_articles" ADD CONSTRAINT "mfm_articles_published_revision_fk" FOREIGN KEY ("organization_id", "published_revision_id")
  REFERENCES "mfm_article_revisions" ("organization_id", "id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE "mfm_article_transitions" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "article_id"       TEXT NOT NULL,
  "from_status"      TEXT NOT NULL,
  "to_status"        TEXT NOT NULL,
  "actor_id"         TEXT,
  "note"             TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_article_transitions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_article_transitions_status_check" CHECK (
    "from_status" IN ('draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'published', 'archived')
    AND "to_status" IN ('draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'published', 'archived')
    AND "from_status" <> "to_status"),
  CONSTRAINT "mfm_article_transitions_article_fk" FOREIGN KEY ("organization_id", "article_id")
    REFERENCES "mfm_articles" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "mfm_article_transitions_article_idx" ON "mfm_article_transitions" ("article_id", "created_at");

-- ===========================================================================
-- Pages: controlled, section-based composition (no free-form HTML/JS)
-- ===========================================================================
CREATE TABLE "mfm_pages" (
  "id"                     TEXT NOT NULL,
  "organization_id"        TEXT NOT NULL,
  "key"                    TEXT NOT NULL,
  "internal_title"         TEXT NOT NULL,
  "status"                 TEXT NOT NULL DEFAULT 'draft',
  "scheduled_at"           TIMESTAMPTZ(6),
  "published_at"           TIMESTAMPTZ(6),
  "published_revision_id"  TEXT,
  "revision_count"         INTEGER NOT NULL DEFAULT 0,
  "created_by"             TEXT NOT NULL,
  "updated_by"             TEXT NOT NULL,
  "created_at"             TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"             TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at"             TIMESTAMPTZ(6),
  CONSTRAINT "mfm_pages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_pages_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "mfm_pages_org_key_uq" UNIQUE ("organization_id", "key"),
  CONSTRAINT "mfm_pages_key_check" CHECK ("key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- "draft" here means "never published / unpublished"; a published page with pending edits stays
  -- "published" (the public sees its snapshot) and has_unpublished_changes is derived in code.
  CONSTRAINT "mfm_pages_status_check" CHECK ("status" IN ('draft', 'scheduled', 'published', 'archived')),
  CONSTRAINT "mfm_pages_scheduled_check" CHECK ("status" <> 'scheduled' OR "scheduled_at" IS NOT NULL),
  CONSTRAINT "mfm_pages_published_check" CHECK (
    "status" <> 'published' OR ("published_at" IS NOT NULL AND "published_revision_id" IS NOT NULL))
);
CREATE INDEX "mfm_pages_due_idx" ON "mfm_pages" ("scheduled_at") WHERE "status" = 'scheduled' AND "deleted_at" IS NULL;

CREATE TABLE "mfm_page_locales" (
  "organization_id"  TEXT NOT NULL,
  "page_id"          TEXT NOT NULL,
  "locale"           TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "slug"             TEXT NOT NULL,
  "seo_title"        TEXT,
  "seo_description"  TEXT,
  "og_title"         TEXT,
  "og_description"   TEXT,
  "og_media_id"      TEXT,
  "canonical_url"    TEXT,
  "robots"           TEXT NOT NULL DEFAULT 'index,follow',
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_page_locales_pkey" PRIMARY KEY ("page_id", "locale"),
  CONSTRAINT "mfm_page_locales_slug_uq" UNIQUE ("organization_id", "locale", "slug"),
  CONSTRAINT "mfm_page_locales_locale_check" CHECK ("locale" IN ('en', 'ar')),
  -- The home page's slug is the empty string; every other slug follows the article rule.
  CONSTRAINT "mfm_page_locales_slug_check" CHECK ("slug" = '' OR ("slug" = lower("slug") AND "slug" ~ '^[[:alnum:]]+(-[[:alnum:]]+)*$' AND char_length("slug") <= 160)),
  CONSTRAINT "mfm_page_locales_robots_check" CHECK ("robots" IN ('index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow')),
  CONSTRAINT "mfm_page_locales_page_fk" FOREIGN KEY ("organization_id", "page_id")
    REFERENCES "mfm_pages" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "mfm_page_locales_og_media_fk" FOREIGN KEY ("organization_id", "og_media_id")
    REFERENCES "mfm_media" ("organization_id", "id") ON DELETE NO ACTION
);

CREATE TABLE "mfm_page_sections" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "page_id"          TEXT NOT NULL,
  "type"             TEXT NOT NULL,
  "position"         INTEGER NOT NULL,
  "visible"          BOOLEAN NOT NULL DEFAULT true,
  "variant"          TEXT NOT NULL DEFAULT 'default',
  -- { "config": {...}, "en": {...}, "ar": {...} }, validated per type by the app's Zod schemas.
  "content"          JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_page_sections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_page_sections_position_uq" UNIQUE ("page_id", "position") DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT "mfm_page_sections_type_check" CHECK ("type" IN (
    'hero', 'rich_text', 'image_text', 'statistics', 'services_grid', 'team_members', 'testimonials',
    'case_studies', 'logo_wall', 'cta', 'faq', 'media_gallery', 'contact_info')),
  CONSTRAINT "mfm_page_sections_position_check" CHECK ("position" >= 0),
  CONSTRAINT "mfm_page_sections_variant_check" CHECK ("variant" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT "mfm_page_sections_content_check" CHECK (jsonb_typeof("content") = 'object'),
  CONSTRAINT "mfm_page_sections_page_fk" FOREIGN KEY ("organization_id", "page_id")
    REFERENCES "mfm_pages" ("organization_id", "id") ON DELETE CASCADE
);

CREATE TABLE "mfm_page_revisions" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "page_id"          TEXT NOT NULL,
  "number"           INTEGER NOT NULL,
  "reason"           TEXT NOT NULL,
  "snapshot"         JSONB NOT NULL,
  "editor_id"        TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_page_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mfm_page_revisions_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "mfm_page_revisions_number_uq" UNIQUE ("page_id", "number"),
  CONSTRAINT "mfm_page_revisions_reason_check" CHECK ("reason" IN ('save', 'publish', 'restore')),
  CONSTRAINT "mfm_page_revisions_page_fk" FOREIGN KEY ("organization_id", "page_id")
    REFERENCES "mfm_pages" ("organization_id", "id") ON DELETE CASCADE
);

ALTER TABLE "mfm_pages" ADD CONSTRAINT "mfm_pages_published_revision_fk" FOREIGN KEY ("organization_id", "published_revision_id")
  REFERENCES "mfm_page_revisions" ("organization_id", "id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- ===========================================================================
-- Media usage references (safe deletion) and workspace settings
-- ===========================================================================
CREATE TABLE "mfm_media_usages" (
  "organization_id"  TEXT NOT NULL,
  "media_id"         TEXT NOT NULL,
  "owner_type"       TEXT NOT NULL,
  "owner_id"         TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_media_usages_pkey" PRIMARY KEY ("media_id", "owner_type", "owner_id"),
  CONSTRAINT "mfm_media_usages_owner_check" CHECK ("owner_type" IN ('article', 'page', 'category')),
  CONSTRAINT "mfm_media_usages_media_fk" FOREIGN KEY ("organization_id", "media_id")
    REFERENCES "mfm_media" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "mfm_media_usages_owner_idx" ON "mfm_media_usages" ("organization_id", "owner_type", "owner_id");

CREATE TABLE "mfm_settings" (
  "organization_id"  TEXT NOT NULL,
  "default_locale"   TEXT NOT NULL DEFAULT 'en',
  "site_url"         TEXT,
  "settings"         JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updated_by"       TEXT,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mfm_settings_pkey" PRIMARY KEY ("organization_id"),
  CONSTRAINT "mfm_settings_locale_check" CHECK ("default_locale" IN ('en', 'ar')),
  CONSTRAINT "mfm_settings_json_check" CHECK (jsonb_typeof("settings") = 'object')
);

-- ===========================================================================
-- Triggers: updated_at, append-only history
-- ===========================================================================
CREATE TRIGGER mfm_categories_set_updated_at        BEFORE UPDATE ON "mfm_categories"        FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_category_locales_set_updated_at  BEFORE UPDATE ON "mfm_category_locales"  FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_tags_set_updated_at              BEFORE UPDATE ON "mfm_tags"              FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_tag_locales_set_updated_at       BEFORE UPDATE ON "mfm_tag_locales"       FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_media_set_updated_at             BEFORE UPDATE ON "mfm_media"             FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_articles_set_updated_at          BEFORE UPDATE ON "mfm_articles"          FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_article_locales_set_updated_at   BEFORE UPDATE ON "mfm_article_locales"   FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_pages_set_updated_at             BEFORE UPDATE ON "mfm_pages"             FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_page_locales_set_updated_at      BEFORE UPDATE ON "mfm_page_locales"      FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_page_sections_set_updated_at     BEFORE UPDATE ON "mfm_page_sections"     FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER mfm_settings_set_updated_at          BEFORE UPDATE ON "mfm_settings"          FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();

-- Revisions and transitions are history: never rewritten. Only UPDATE is blocked, so deleting the
-- parent (a hard delete, which the app does not do; it soft-deletes) still cascades.
CREATE OR REPLACE FUNCTION mfm_history_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER mfm_article_revisions_immutable   BEFORE UPDATE ON "mfm_article_revisions"   FOR EACH ROW EXECUTE FUNCTION mfm_history_immutable();
CREATE TRIGGER mfm_article_transitions_immutable BEFORE UPDATE ON "mfm_article_transitions" FOR EACH ROW EXECUTE FUNCTION mfm_history_immutable();
CREATE TRIGGER mfm_page_revisions_immutable      BEFORE UPDATE ON "mfm_page_revisions"      FOR EACH ROW EXECUTE FUNCTION mfm_history_immutable();

-- ===========================================================================
-- Row-level security: tenant_isolation on every MFM table, FORCEd (same policy text as Atlas)
-- ===========================================================================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'mfm_categories', 'mfm_category_locales', 'mfm_tags', 'mfm_tag_locales', 'mfm_media',
    'mfm_articles', 'mfm_article_locales', 'mfm_article_tags', 'mfm_article_revisions',
    'mfm_article_transitions', 'mfm_pages', 'mfm_page_locales', 'mfm_page_sections',
    'mfm_page_revisions', 'mfm_media_usages', 'mfm_settings'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (organization_id = current_setting(''app.organization_id'', true))
         WITH CHECK (organization_id = current_setting(''app.organization_id'', true))',
      t
    );
  END LOOP;
END $$;
