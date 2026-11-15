-- AURIC Workspace domain (app/workspace/*), one migration, same shape as Atlas's own domain migration:
-- composite (organization_id, id) unique keys, composite FKs to the parent (a child tagged with the wrong
-- tenant is rejected by the FK, not a trigger), string-union CHECK constraints, updated_at triggers, list
-- indexes, and tenant_isolation RLS on every table (auric_set_updated_at() and the auric_app / auric_system
-- grants already exist from the Core baseline + security migrations that precede this one).
--
-- Hand-written rather than diffed by `prisma migrate dev`; prisma/schema/workspace-*.prisma mirror these
-- tables for the Prisma -> Kysely type generator only.
--
-- TENANCY MODEL
--   * Client tables belong to the CLIENT's organization (organization_id = client org).
--   * Internal tables (workspace_clients, workspace_internal_notes, workspace_project_directory) belong to
--     AURIC's OWN organization, marked by organizations.settings.workspaceKind = 'internal'. A client
--     session's active tenant is the client org, so these rows are invisible to clients in the database.
--   * Mixed content inside a client org (unpublished updates and deliverables, internal-only tasks and
--     activity) is additionally hidden from client sessions by RESTRICTIVE policies that ask whether the
--     current user is AURIC staff.
--   * Users are global Core identities; user-id columns hold Core users.id without an FK, like Atlas.

-- ===========================================================================
-- Helpers
-- ===========================================================================

-- Is this user an AURIC staff member? True when they belong to the internal AURIC organization. SECURITY
-- DEFINER so the lookup is not itself filtered by the caller's row-level security.
CREATE OR REPLACE FUNCTION workspace_is_staff(uid TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM organization_members m
      JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = uid
       AND o.settings ->> 'workspaceKind' = 'internal'
  );
$$;

-- Internal tables may only ever hold rows for the internal AURIC organization.
CREATE OR REPLACE FUNCTION workspace_require_internal_org()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM organizations o
     WHERE o.id = NEW.organization_id AND o.settings ->> 'workspaceKind' = 'internal'
  ) THEN
    RAISE EXCEPTION 'workspace: % rows belong to the internal AURIC organization', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- ===========================================================================
-- Client-organization tables: projects, team, phases, milestones, tasks
-- ===========================================================================
CREATE TABLE "workspace_projects" (
  "id"                   TEXT NOT NULL,
  "organization_id"      TEXT NOT NULL,
  "name"                 TEXT NOT NULL,
  "slug"                 TEXT NOT NULL,
  "kind"                 TEXT NOT NULL DEFAULT 'other',
  "summary"              TEXT NOT NULL DEFAULT '',
  "objectives"           JSONB NOT NULL DEFAULT '[]',
  "status"               TEXT NOT NULL DEFAULT 'on-track',
  "manual_progress_pct"  INTEGER,
  "start_on"             DATE,
  "due_on"               DATE,
  "owner_user_id"        TEXT NOT NULL,
  "created_by"           TEXT NOT NULL,
  "created_at"           TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"           TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_projects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_projects_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_projects_org_slug_uq" UNIQUE ("organization_id", "slug"),
  CONSTRAINT "workspace_projects_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_projects_kind_check" CHECK ("kind" IN ('video', 'design', 'content', 'website', 'app', 'system', 'strategy', 'other')),
  CONSTRAINT "workspace_projects_status_check" CHECK ("status" IN ('on-track', 'in-review', 'waiting', 'complete')),
  CONSTRAINT "workspace_projects_progress_check" CHECK ("manual_progress_pct" IS NULL OR "manual_progress_pct" BETWEEN 0 AND 100),
  CONSTRAINT "workspace_projects_dates_check" CHECK ("start_on" IS NULL OR "due_on" IS NULL OR "due_on" >= "start_on")
);
CREATE INDEX "workspace_projects_org_idx" ON "workspace_projects" ("organization_id", "status");

CREATE TABLE "workspace_project_members" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "user_id"          TEXT NOT NULL,
  "member_role"      TEXT NOT NULL,
  "kind"             TEXT NOT NULL,
  "added_by"         TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_project_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_project_members_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_project_members_user_uq" UNIQUE ("organization_id", "project_id", "user_id"),
  CONSTRAINT "workspace_project_members_kind_check" CHECK ("kind" IN ('staff', 'client')),
  CONSTRAINT "workspace_project_members_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "workspace_project_members_user_idx" ON "workspace_project_members" ("organization_id", "user_id");

CREATE TABLE "workspace_phases" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "name"             TEXT NOT NULL,
  "position"         INTEGER NOT NULL,
  "status"           TEXT NOT NULL DEFAULT 'next',
  "starts_on"        DATE,
  "ends_on"          DATE,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_phases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_phases_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_phases_position_uq" UNIQUE ("organization_id", "project_id", "position"),
  CONSTRAINT "workspace_phases_status_check" CHECK ("status" IN ('done', 'active', 'next')),
  CONSTRAINT "workspace_phases_dates_check" CHECK ("starts_on" IS NULL OR "ends_on" IS NULL OR "ends_on" >= "starts_on"),
  CONSTRAINT "workspace_phases_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE
);

CREATE TABLE "workspace_milestones" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "phase_id"         TEXT,
  "title"            TEXT NOT NULL,
  "due_on"           DATE NOT NULL,
  "completed_at"     TIMESTAMPTZ(6),
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_milestones_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_milestones_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_milestones_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workspace_milestones_phase_fk" FOREIGN KEY ("organization_id", "phase_id")
    REFERENCES "workspace_phases" ("organization_id", "id") ON DELETE SET NULL ("phase_id")
);
CREATE INDEX "workspace_milestones_project_idx" ON "workspace_milestones" ("organization_id", "project_id", "due_on");

CREATE TABLE "workspace_tasks" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "phase_id"         TEXT,
  "title"            TEXT NOT NULL,
  "owner_user_id"    TEXT,
  "due_on"           DATE,
  "completed_at"     TIMESTAMPTZ(6),
  "client_visible"   BOOLEAN NOT NULL DEFAULT TRUE,
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_tasks_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_tasks_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workspace_tasks_phase_fk" FOREIGN KEY ("organization_id", "phase_id")
    REFERENCES "workspace_phases" ("organization_id", "id") ON DELETE SET NULL ("phase_id")
);
CREATE INDEX "workspace_tasks_project_idx" ON "workspace_tasks" ("organization_id", "project_id", "phase_id");
CREATE INDEX "workspace_tasks_owner_idx" ON "workspace_tasks" ("organization_id", "owner_user_id");

-- ===========================================================================
-- Client requests: explicit status, ownership, and an approval gate for out-of-scope work
-- ===========================================================================
CREATE TABLE "workspace_requests" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "type"             TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "details"          TEXT NOT NULL DEFAULT '',
  "priority"         TEXT NOT NULL DEFAULT 'normal',
  "preferred_on"     DATE,
  "status"           TEXT NOT NULL DEFAULT 'submitted',
  "scope_impact"     TEXT NOT NULL DEFAULT 'possible',
  "approval_state"   TEXT NOT NULL DEFAULT 'pending',
  "approval_note"    TEXT,
  "approved_by"      TEXT,
  "approved_at"      TIMESTAMPTZ(6),
  "owner_user_id"    TEXT,
  "requested_by"     TEXT NOT NULL,
  "deliverable_id"   TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_requests_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_requests_type_check" CHECK ("type" IN ('revision', 'new_task', 'extra_service', 'support')),
  CONSTRAINT "workspace_requests_priority_check" CHECK ("priority" IN ('low', 'normal', 'high', 'urgent')),
  CONSTRAINT "workspace_requests_status_check" CHECK ("status" IN ('submitted', 'in_review', 'awaiting_client', 'in_progress', 'done', 'declined', 'cancelled')),
  CONSTRAINT "workspace_requests_scope_check" CHECK ("scope_impact" IN ('none', 'possible', 'confirmed')),
  CONSTRAINT "workspace_requests_approval_check" CHECK ("approval_state" IN ('not_required', 'pending', 'approved', 'declined')),
  -- "No scope impact" and "approval not required" are the same fact, stored once and checked here.
  CONSTRAINT "workspace_requests_scope_approval_check" CHECK (("scope_impact" = 'none') = ("approval_state" = 'not_required')),
  -- The approval gate: work cannot become committed (in progress or done) until it is approved or in scope.
  CONSTRAINT "workspace_requests_committed_needs_approval_check"
    CHECK ("status" NOT IN ('in_progress', 'done') OR "approval_state" IN ('not_required', 'approved')),
  -- An approval or refusal is always attributed and timestamped.
  CONSTRAINT "workspace_requests_decision_attributed_check"
    CHECK ("approval_state" NOT IN ('approved', 'declined') OR ("approved_by" IS NOT NULL AND "approved_at" IS NOT NULL)),
  CONSTRAINT "workspace_requests_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "workspace_requests_project_idx" ON "workspace_requests" ("organization_id", "project_id", "status");
CREATE INDEX "workspace_requests_owner_idx" ON "workspace_requests" ("organization_id", "owner_user_id", "status");

CREATE TABLE "workspace_request_events" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "request_id"       TEXT NOT NULL,
  "actor_id"         TEXT NOT NULL,
  "event_type"       TEXT NOT NULL,
  "from_status"      TEXT,
  "to_status"        TEXT,
  "note"             TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_request_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_request_events_request_fk" FOREIGN KEY ("organization_id", "request_id")
    REFERENCES "workspace_requests" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "workspace_request_events_request_idx" ON "workspace_request_events" ("organization_id", "request_id", "created_at");

CREATE TABLE "workspace_request_attachments" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "request_id"       TEXT NOT NULL,
  "file_id"          TEXT NOT NULL,
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_request_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_request_attachments_file_uq" UNIQUE ("request_id", "file_id"),
  CONSTRAINT "workspace_request_attachments_request_fk" FOREIGN KEY ("organization_id", "request_id")
    REFERENCES "workspace_requests" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workspace_request_attachments_file_fk" FOREIGN KEY ("file_id") REFERENCES "files" ("id") ON DELETE RESTRICT
);

-- ===========================================================================
-- Deliverables, versions and recorded decisions
-- ===========================================================================
CREATE TABLE "workspace_deliverables" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "kind"             TEXT NOT NULL DEFAULT 'other',
  "status"           TEXT NOT NULL DEFAULT 'draft',
  "current_version"  INTEGER NOT NULL DEFAULT 0,
  "published_at"     TIMESTAMPTZ(6),
  "published_by"     TEXT,
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_deliverables_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_deliverables_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_deliverables_kind_check" CHECK ("kind" IN ('video', 'design', 'document', 'build', 'other')),
  CONSTRAINT "workspace_deliverables_status_check" CHECK ("status" IN ('draft', 'awaiting', 'approved', 'changes')),
  -- Only a published deliverable can be awaiting a decision, approved or sent back.
  CONSTRAINT "workspace_deliverables_published_check" CHECK ("status" = 'draft' OR "published_at" IS NOT NULL),
  CONSTRAINT "workspace_deliverables_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "workspace_deliverables_project_idx" ON "workspace_deliverables" ("organization_id", "project_id", "status");

ALTER TABLE "workspace_requests"
  ADD CONSTRAINT "workspace_requests_deliverable_fk" FOREIGN KEY ("organization_id", "deliverable_id")
    REFERENCES "workspace_deliverables" ("organization_id", "id") ON DELETE SET NULL ("deliverable_id");

CREATE TABLE "workspace_deliverable_versions" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "deliverable_id"   TEXT NOT NULL,
  "version"          INTEGER NOT NULL,
  "file_id"          TEXT,
  "external_url"     TEXT,
  "note"             TEXT NOT NULL DEFAULT '',
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_deliverable_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_deliverable_versions_version_uq" UNIQUE ("organization_id", "deliverable_id", "version"),
  CONSTRAINT "workspace_deliverable_versions_version_check" CHECK ("version" >= 1),
  CONSTRAINT "workspace_deliverable_versions_asset_check" CHECK ("file_id" IS NOT NULL OR "external_url" IS NOT NULL),
  CONSTRAINT "workspace_deliverable_versions_deliverable_fk" FOREIGN KEY ("organization_id", "deliverable_id")
    REFERENCES "workspace_deliverables" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workspace_deliverable_versions_file_fk" FOREIGN KEY ("file_id") REFERENCES "files" ("id") ON DELETE RESTRICT
);

CREATE TABLE "workspace_deliverable_decisions" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "deliverable_id"   TEXT NOT NULL,
  "version"          INTEGER NOT NULL,
  "decision"         TEXT NOT NULL,
  "comment"          TEXT NOT NULL DEFAULT '',
  "decided_by"       TEXT NOT NULL,
  "request_id"       TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_deliverable_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_deliverable_decisions_decision_check" CHECK ("decision" IN ('approved', 'changes_requested')),
  -- Asking for changes must say what to change.
  CONSTRAINT "workspace_deliverable_decisions_comment_check" CHECK ("decision" = 'approved' OR length(btrim("comment")) > 0),
  CONSTRAINT "workspace_deliverable_decisions_deliverable_fk" FOREIGN KEY ("organization_id", "deliverable_id")
    REFERENCES "workspace_deliverables" ("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workspace_deliverable_decisions_request_fk" FOREIGN KEY ("organization_id", "request_id")
    REFERENCES "workspace_requests" ("organization_id", "id") ON DELETE SET NULL ("request_id")
);
CREATE INDEX "workspace_deliverable_decisions_deliverable_idx" ON "workspace_deliverable_decisions" ("organization_id", "deliverable_id", "created_at");

-- ===========================================================================
-- Client-facing updates (draft until explicitly published) and the activity feed
-- ===========================================================================
CREATE TABLE "workspace_updates" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "body"             TEXT NOT NULL,
  "author_id"        TEXT NOT NULL,
  "published_at"     TIMESTAMPTZ(6),
  "published_by"     TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_updates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_updates_org_id_uq" UNIQUE ("organization_id", "id"),
  -- Publishing is attributed: a published update always says who published it.
  CONSTRAINT "workspace_updates_published_by_check" CHECK ("published_at" IS NULL OR "published_by" IS NOT NULL),
  CONSTRAINT "workspace_updates_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "workspace_updates_project_idx" ON "workspace_updates" ("organization_id", "project_id", "published_at" DESC);

CREATE TABLE "workspace_activity" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "actor_id"         TEXT NOT NULL,
  "kind"             TEXT NOT NULL,
  "text"             TEXT NOT NULL,
  "client_visible"   BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_activity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_activity_project_fk" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "workspace_projects" ("organization_id", "id") ON DELETE CASCADE
);
CREATE INDEX "workspace_activity_project_idx" ON "workspace_activity" ("organization_id", "project_id", "created_at" DESC);

-- ===========================================================================
-- Internal tables: rows belong to AURIC's own organization only
-- ===========================================================================
CREATE TABLE "workspace_clients" (
  "id"                      TEXT NOT NULL,
  "organization_id"         TEXT NOT NULL,
  "client_organization_id"  TEXT NOT NULL,
  "name"                    TEXT NOT NULL,
  "status"                  TEXT NOT NULL DEFAULT 'active',
  "account_manager_id"      TEXT NOT NULL,
  "created_by"              TEXT NOT NULL,
  "created_at"              TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"              TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_clients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_clients_org_id_uq" UNIQUE ("organization_id", "id"),
  CONSTRAINT "workspace_clients_client_org_uq" UNIQUE ("client_organization_id"),
  CONSTRAINT "workspace_clients_status_check" CHECK ("status" IN ('active', 'paused', 'archived')),
  CONSTRAINT "workspace_clients_not_self_check" CHECK ("organization_id" <> "client_organization_id"),
  CONSTRAINT "workspace_clients_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_clients_client_org_fk" FOREIGN KEY ("client_organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT
);
CREATE INDEX "workspace_clients_org_idx" ON "workspace_clients" ("organization_id", "status");

CREATE TABLE "workspace_internal_notes" (
  "id"                      TEXT NOT NULL,
  "organization_id"         TEXT NOT NULL,
  "client_organization_id"  TEXT NOT NULL,
  "project_id"              TEXT,
  "subject_type"            TEXT NOT NULL,
  "subject_id"              TEXT NOT NULL,
  "body"                    TEXT NOT NULL,
  "pinned"                  BOOLEAN NOT NULL DEFAULT FALSE,
  "author_id"               TEXT NOT NULL,
  "created_at"              TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"              TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_internal_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_internal_notes_subject_check" CHECK ("subject_type" IN ('client', 'project', 'request', 'deliverable')),
  CONSTRAINT "workspace_internal_notes_body_check" CHECK (length(btrim("body")) > 0),
  CONSTRAINT "workspace_internal_notes_client_fk" FOREIGN KEY ("client_organization_id")
    REFERENCES "workspace_clients" ("client_organization_id") ON DELETE CASCADE
);
CREATE INDEX "workspace_internal_notes_subject_idx" ON "workspace_internal_notes" ("organization_id", "client_organization_id", "subject_type", "subject_id");

CREATE TABLE "workspace_project_directory" (
  "id"                      TEXT NOT NULL,
  "organization_id"         TEXT NOT NULL,
  "client_organization_id"  TEXT NOT NULL,
  "client_name"             TEXT NOT NULL,
  "project_id"              TEXT NOT NULL,
  "project_name"            TEXT NOT NULL,
  "status"                  TEXT NOT NULL,
  "progress_pct"            INTEGER NOT NULL DEFAULT 0,
  "owner_user_id"           TEXT NOT NULL,
  "due_on"                  DATE,
  "open_requests"           INTEGER NOT NULL DEFAULT 0,
  "awaiting_review"         INTEGER NOT NULL DEFAULT 0,
  "updated_at"              TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_project_directory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_project_directory_project_uq" UNIQUE ("organization_id", "client_organization_id", "project_id"),
  CONSTRAINT "workspace_project_directory_status_check" CHECK ("status" IN ('on-track', 'in-review', 'waiting', 'complete')),
  CONSTRAINT "workspace_project_directory_progress_check" CHECK ("progress_pct" BETWEEN 0 AND 100),
  CONSTRAINT "workspace_project_directory_client_fk" FOREIGN KEY ("client_organization_id")
    REFERENCES "workspace_clients" ("client_organization_id") ON DELETE CASCADE
);
CREATE INDEX "workspace_project_directory_org_idx" ON "workspace_project_directory" ("organization_id", "status");

CREATE TRIGGER workspace_clients_internal_org            BEFORE INSERT ON "workspace_clients"            FOR EACH ROW EXECUTE FUNCTION workspace_require_internal_org();
CREATE TRIGGER workspace_internal_notes_internal_org     BEFORE INSERT ON "workspace_internal_notes"     FOR EACH ROW EXECUTE FUNCTION workspace_require_internal_org();
CREATE TRIGGER workspace_project_directory_internal_org  BEFORE INSERT ON "workspace_project_directory"  FOR EACH ROW EXECUTE FUNCTION workspace_require_internal_org();

-- ===========================================================================
-- updated_at triggers
-- ===========================================================================
CREATE TRIGGER workspace_projects_set_updated_at           BEFORE UPDATE ON "workspace_projects"           FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_phases_set_updated_at             BEFORE UPDATE ON "workspace_phases"             FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_milestones_set_updated_at         BEFORE UPDATE ON "workspace_milestones"         FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_tasks_set_updated_at              BEFORE UPDATE ON "workspace_tasks"              FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_requests_set_updated_at           BEFORE UPDATE ON "workspace_requests"           FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_deliverables_set_updated_at       BEFORE UPDATE ON "workspace_deliverables"       FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_updates_set_updated_at            BEFORE UPDATE ON "workspace_updates"            FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_clients_set_updated_at            BEFORE UPDATE ON "workspace_clients"            FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_internal_notes_set_updated_at     BEFORE UPDATE ON "workspace_internal_notes"     FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_project_directory_set_updated_at  BEFORE UPDATE ON "workspace_project_directory"  FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();

-- ===========================================================================
-- Row-level security
--   1. tenant_isolation (permissive) on EVERY table: a row is visible only inside its own organization.
--   2. Visibility policies (RESTRICTIVE, ANDed with the above) on tables that mix client-visible and
--      internal content: a client session sees published / client-visible rows only, AURIC staff see all.
-- FORCE so the table owner is filtered too. (GRANTs to auric_app / auric_system come from the default
-- privileges set in the Core security migration.)
-- ===========================================================================
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workspace_projects', 'workspace_project_members', 'workspace_phases', 'workspace_milestones',
    'workspace_tasks', 'workspace_requests', 'workspace_request_events', 'workspace_request_attachments',
    'workspace_deliverables', 'workspace_deliverable_versions', 'workspace_deliverable_decisions',
    'workspace_updates', 'workspace_activity',
    'workspace_clients', 'workspace_internal_notes', 'workspace_project_directory'
  ]
  LOOP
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

CREATE POLICY client_visibility ON "workspace_tasks" AS RESTRICTIVE
  USING ("client_visible" OR workspace_is_staff(current_setting('app.user_id', true)));

CREATE POLICY client_visibility ON "workspace_activity" AS RESTRICTIVE
  USING ("client_visible" OR workspace_is_staff(current_setting('app.user_id', true)));

CREATE POLICY client_visibility ON "workspace_updates" AS RESTRICTIVE
  USING ("published_at" IS NOT NULL OR workspace_is_staff(current_setting('app.user_id', true)));

CREATE POLICY client_visibility ON "workspace_deliverables" AS RESTRICTIVE
  USING ("published_at" IS NOT NULL OR workspace_is_staff(current_setting('app.user_id', true)));

-- Versions and decisions follow their deliverable: the sub-select runs under the caller's RLS, so a draft
-- deliverable's history is as hidden from a client as the deliverable itself.
CREATE POLICY client_visibility ON "workspace_deliverable_versions" AS RESTRICTIVE
  USING (EXISTS (
    SELECT 1 FROM "workspace_deliverables" d
     WHERE d."organization_id" = "workspace_deliverable_versions"."organization_id"
       AND d."id" = "workspace_deliverable_versions"."deliverable_id"));

CREATE POLICY client_visibility ON "workspace_deliverable_decisions" AS RESTRICTIVE
  USING (EXISTS (
    SELECT 1 FROM "workspace_deliverables" d
     WHERE d."organization_id" = "workspace_deliverable_decisions"."organization_id"
       AND d."id" = "workspace_deliverable_decisions"."deliverable_id"));
