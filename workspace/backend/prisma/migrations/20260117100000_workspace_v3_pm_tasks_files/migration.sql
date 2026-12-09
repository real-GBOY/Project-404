-- AURIC Workspace v3: project managers, tasks, files, deliverables, client requests.
-- See workspace/docs/AURIC_WORKSPACE_IMPLEMENTATION_PLAN.md.
--
-- Additive only: new columns with defaults, wider CHECKs, new tables, new policies. Nothing is dropped. The one
-- data change removes exact duplicate team assignments (same project and person) so a unique index can protect
-- them from now on; the oldest assignment is kept.
--
-- Who reaches what, enforced here and again by RBAC on every endpoint:
--   admin    (workspace_admin in the AURIC org)          every company's rows, read and write
--   manager  (project_role = 'manager' on the project)   their projects: read and write tasks, files,
--                                                        deliverables, milestones, team, requests
--   member   (on the project team)                       read the project and its files; their own tasks
--   client   (tenant = their company's org)              their company's projects; client-shared files;
--                                                        published deliverables; their own requests and
--                                                        feedback. Never tasks or internal files.

-- ===========================================================================
-- 1. Project team: a manager or a member
-- ===========================================================================
ALTER TABLE "workspace_project_members"
  ADD COLUMN "project_role" TEXT NOT NULL DEFAULT 'member';
ALTER TABLE "workspace_project_members"
  ADD CONSTRAINT "workspace_project_members_role_check" CHECK ("project_role" IN ('manager', 'member'));

DELETE FROM "workspace_project_members" a
 USING "workspace_project_members" b
 WHERE a."project_id" = b."project_id" AND a."user_id" = b."user_id"
   AND (a."created_at", a."id") > (b."created_at", b."id");
CREATE UNIQUE INDEX "workspace_project_members_project_user_uq"
  ON "workspace_project_members" ("project_id", "user_id");

-- A project's lead (lead_user_id) is its primary project manager; give leads set before v3 a manager row.
INSERT INTO "workspace_project_members" ("id", "organization_id", "project_id", "user_id", "responsibility", "project_role", "added_by")
SELECT 'wpm_' || substr(md5(p."id" || p."lead_user_id"), 1, 21), p."organization_id", p."id", p."lead_user_id", 'Project manager', 'manager', p."created_by"
  FROM "workspace_projects" p
 WHERE p."lead_user_id" IS NOT NULL
ON CONFLICT ("project_id", "user_id") DO UPDATE SET "project_role" = 'manager';

-- ===========================================================================
-- 2. Projects can be archived
-- ===========================================================================
ALTER TABLE "workspace_projects" DROP CONSTRAINT "workspace_projects_status_check";
ALTER TABLE "workspace_projects"
  ADD CONSTRAINT "workspace_projects_status_check"
  CHECK ("status" IN ('planning', 'in_progress', 'on_hold', 'completed', 'archived'));

-- ===========================================================================
-- 3. Invitations: the project manager role, and projects a PM gets on acceptance
-- ===========================================================================
ALTER TABLE "workspace_invitations" DROP CONSTRAINT "workspace_invitations_role_check";
ALTER TABLE "workspace_invitations"
  ADD CONSTRAINT "workspace_invitations_role_check"
  CHECK ("role_key" IN ('workspace_admin', 'project_manager', 'team_member', 'client_user'));
ALTER TABLE "workspace_invitations" ADD COLUMN "project_ids" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "workspace_invitations" ADD COLUMN "email_sent_at" TIMESTAMPTZ(6);

-- ===========================================================================
-- 4. Helpers
-- ===========================================================================
-- A manager of this project (and an active account). SECURITY DEFINER: policies can ask without recursing.
CREATE OR REPLACE FUNCTION workspace_is_manager(pid TEXT, uid TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT uid IS NOT NULL AND uid <> '' AND EXISTS (
    SELECT 1 FROM workspace_project_members m
      JOIN users u ON u.id = m.user_id
     WHERE m.project_id = pid AND m.user_id = uid AND m.project_role = 'manager' AND u.status = 'active'
  );
$$;



-- ===========================================================================
-- 5. Managers write on their own projects (projects, team, milestones)
-- ===========================================================================
CREATE POLICY workspace_manager_update ON "workspace_projects" FOR UPDATE
  USING (workspace_is_manager("id", current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_manager("id", current_setting('app.user_id', true)));
CREATE POLICY workspace_manager_write ON "workspace_project_members" FOR ALL
  USING (workspace_is_manager("project_id", current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_manager("project_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_manager_write ON "workspace_milestones" FOR ALL
  USING (workspace_is_manager("project_id", current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_manager("project_id", current_setting('app.user_id', true)));

-- ===========================================================================
-- 6. Tables
-- ===========================================================================
CREATE TABLE "workspace_tasks" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "description"      TEXT NOT NULL DEFAULT '',
  "assignee_id"      TEXT,
  "created_by"       TEXT NOT NULL,
  "priority"         TEXT NOT NULL DEFAULT 'normal',
  "status"           TEXT NOT NULL DEFAULT 'todo',
  "due_on"           DATE,
  "submitted_at"     TIMESTAMPTZ(6),
  "completed_at"     TIMESTAMPTZ(6),
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_tasks_priority_check" CHECK ("priority" IN ('low', 'normal', 'high', 'urgent')),
  CONSTRAINT "workspace_tasks_status_check" CHECK ("status" IN ('todo', 'in_progress', 'in_review', 'revision_needed', 'completed')),
  CONSTRAINT "workspace_tasks_completed_check" CHECK (("status" = 'completed') = ("completed_at" IS NOT NULL)),
  CONSTRAINT "workspace_tasks_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_tasks_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_tasks_assignee_fk" FOREIGN KEY ("assignee_id") REFERENCES "users" ("id") ON DELETE SET NULL
);
CREATE INDEX "workspace_tasks_project_idx" ON "workspace_tasks" ("organization_id", "project_id");
CREATE INDEX "workspace_tasks_assignee_idx" ON "workspace_tasks" ("assignee_id", "status");

CREATE TABLE "workspace_files" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "task_id"          TEXT,
  "core_file_id"     TEXT NOT NULL,
  "name"             TEXT NOT NULL,
  "content_type"     TEXT NOT NULL,
  "byte_size"        BIGINT NOT NULL,
  "description"      TEXT NOT NULL DEFAULT '',
  "visibility"       TEXT NOT NULL DEFAULT 'internal',
  "uploaded_by"      TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_files_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_files_visibility_check" CHECK ("visibility" IN ('internal', 'client', 'deliverable')),
  CONSTRAINT "workspace_files_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_files_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_files_task_fk" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks" ("id") ON DELETE SET NULL,
  CONSTRAINT "workspace_files_core_fk" FOREIGN KEY ("core_file_id") REFERENCES "files" ("id")
);
CREATE INDEX "workspace_files_project_idx" ON "workspace_files" ("organization_id", "project_id", "visibility");
CREATE INDEX "workspace_files_task_idx" ON "workspace_files" ("task_id");

CREATE TABLE "workspace_task_comments" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "task_id"          TEXT NOT NULL,
  "author_id"        TEXT NOT NULL,
  "kind"             TEXT NOT NULL DEFAULT 'comment',
  "body"             TEXT NOT NULL DEFAULT '',
  "file_id"          TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_task_comments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_task_comments_kind_check" CHECK ("kind" IN ('comment', 'submission', 'approval', 'revision_request')),
  CONSTRAINT "workspace_task_comments_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_task_comments_task_fk" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_task_comments_file_fk" FOREIGN KEY ("file_id") REFERENCES "workspace_files" ("id") ON DELETE SET NULL
);
CREATE INDEX "workspace_task_comments_task_idx" ON "workspace_task_comments" ("task_id", "created_at");

CREATE TABLE "workspace_deliverables" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "description"      TEXT NOT NULL DEFAULT '',
  "current_version"  INTEGER NOT NULL DEFAULT 0,
  "created_by"       TEXT NOT NULL,
  "published_at"     TIMESTAMPTZ(6),
  "published_by"     TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_deliverables_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_deliverables_publisher_check" CHECK (("published_at" IS NULL) = ("published_by" IS NULL)),
  CONSTRAINT "workspace_deliverables_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_deliverables_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE CASCADE
);
CREATE INDEX "workspace_deliverables_project_idx" ON "workspace_deliverables" ("organization_id", "project_id");

CREATE TABLE "workspace_deliverable_versions" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "deliverable_id"   TEXT NOT NULL,
  "version_no"       INTEGER NOT NULL,
  "file_id"          TEXT,
  "link_url"         TEXT NOT NULL DEFAULT '',
  "note"             TEXT NOT NULL DEFAULT '',
  "created_by"       TEXT NOT NULL,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_deliverable_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_deliverable_versions_uq" UNIQUE ("deliverable_id", "version_no"),
  CONSTRAINT "workspace_deliverable_versions_content_check" CHECK ("file_id" IS NOT NULL OR "link_url" <> ''),
  CONSTRAINT "workspace_deliverable_versions_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_deliverable_versions_deliverable_fk" FOREIGN KEY ("deliverable_id") REFERENCES "workspace_deliverables" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_deliverable_versions_file_fk" FOREIGN KEY ("file_id") REFERENCES "workspace_files" ("id") ON DELETE RESTRICT
);

CREATE TABLE "workspace_deliverable_feedback" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT NOT NULL,
  "deliverable_id"   TEXT NOT NULL,
  "version_no"       INTEGER NOT NULL,
  "author_id"        TEXT NOT NULL,
  "decision"         TEXT NOT NULL DEFAULT 'comment',
  "body"             TEXT NOT NULL DEFAULT '',
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_deliverable_feedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_deliverable_feedback_decision_check" CHECK ("decision" IN ('comment', 'approved', 'changes_requested')),
  CONSTRAINT "workspace_deliverable_feedback_reason_check" CHECK ("decision" <> 'changes_requested' OR "body" <> ''),
  CONSTRAINT "workspace_deliverable_feedback_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_deliverable_feedback_deliverable_fk" FOREIGN KEY ("deliverable_id") REFERENCES "workspace_deliverables" ("id") ON DELETE CASCADE
);
CREATE INDEX "workspace_deliverable_feedback_idx" ON "workspace_deliverable_feedback" ("deliverable_id", "created_at");

CREATE TABLE "workspace_requests" (
  "id"               TEXT NOT NULL,
  "organization_id"  TEXT NOT NULL,
  "project_id"       TEXT,
  "deliverable_id"   TEXT,
  "kind"             TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "body"             TEXT NOT NULL DEFAULT '',
  "status"           TEXT NOT NULL DEFAULT 'submitted',
  "created_by"       TEXT NOT NULL,
  "reviewed_by"      TEXT,
  "review_note"      TEXT NOT NULL DEFAULT '',
  "task_id"          TEXT,
  "created_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_requests_kind_check" CHECK ("kind" IN ('new_service', 'project', 'revision')),
  CONSTRAINT "workspace_requests_status_check" CHECK ("status" IN ('submitted', 'under_review', 'approved', 'rejected', 'converted')),
  CONSTRAINT "workspace_requests_project_check" CHECK ("kind" = 'new_service' OR "project_id" IS NOT NULL),
  CONSTRAINT "workspace_requests_converted_check" CHECK (("status" = 'converted') = ("task_id" IS NOT NULL)),
  CONSTRAINT "workspace_requests_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_requests_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE SET NULL,
  CONSTRAINT "workspace_requests_deliverable_fk" FOREIGN KEY ("deliverable_id") REFERENCES "workspace_deliverables" ("id") ON DELETE SET NULL,
  CONSTRAINT "workspace_requests_task_fk" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks" ("id") ON DELETE SET NULL
);
CREATE INDEX "workspace_requests_org_idx" ON "workspace_requests" ("organization_id", "status");

CREATE TRIGGER workspace_tasks_set_updated_at        BEFORE UPDATE ON "workspace_tasks"        FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_deliverables_set_updated_at BEFORE UPDATE ON "workspace_deliverables" FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();
CREATE TRIGGER workspace_requests_set_updated_at     BEFORE UPDATE ON "workspace_requests"     FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();

-- The assignee of this task? Lets comment policies ask without reading tasks under the caller's RLS.
CREATE OR REPLACE FUNCTION workspace_is_task_assignee(tid TEXT, uid TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT uid IS NOT NULL AND uid <> '' AND EXISTS (
    SELECT 1 FROM workspace_tasks t JOIN users u ON u.id = t.assignee_id
     WHERE t.id = tid AND t.assignee_id = uid AND u.status = 'active'
  );
$$;

-- ===========================================================================
-- 7. Row-level security on the new tables
-- ===========================================================================
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workspace_tasks', 'workspace_task_comments', 'workspace_files', 'workspace_deliverables',
    'workspace_deliverable_versions', 'workspace_deliverable_feedback', 'workspace_requests'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    -- The company's own users (clients) work inside their organization.
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (organization_id = current_setting(''app.organization_id'', true))
         WITH CHECK (organization_id = current_setting(''app.organization_id'', true))', t);
    -- AURIC admins: everything.
    EXECUTE format(
      'CREATE POLICY workspace_admin_access ON %I
         USING (workspace_is_admin(current_setting(''app.user_id'', true)))
         WITH CHECK (workspace_is_admin(current_setting(''app.user_id'', true)))', t);
    -- The project's managers: everything on their projects.
    EXECUTE format(
      'CREATE POLICY workspace_manager_write ON %I
         USING (project_id IS NOT NULL AND workspace_is_manager(project_id, current_setting(''app.user_id'', true)))
         WITH CHECK (project_id IS NOT NULL AND workspace_is_manager(project_id, current_setting(''app.user_id'', true)))', t);
    -- Clients never change or delete these rows directly (updates go through staff); staff policies still apply.
    EXECUTE format(
      'CREATE POLICY client_no_update ON %I AS RESTRICTIVE FOR UPDATE
         USING (workspace_is_staff(current_setting(''app.user_id'', true)))', t);
    EXECUTE format(
      'CREATE POLICY client_no_delete ON %I AS RESTRICTIVE FOR DELETE
         USING (workspace_is_staff(current_setting(''app.user_id'', true)))', t);
  END LOOP;
END $$;

-- Tasks and their comments are internal: clients never see them. Members see the tasks assigned to them.
CREATE POLICY client_visibility ON "workspace_tasks" AS RESTRICTIVE
  USING (workspace_is_staff(current_setting('app.user_id', true)));
CREATE POLICY workspace_assignee_read ON "workspace_tasks" FOR SELECT
  USING ("assignee_id" = current_setting('app.user_id', true));
CREATE POLICY workspace_assignee_update ON "workspace_tasks" FOR UPDATE
  USING ("assignee_id" = current_setting('app.user_id', true))
  WITH CHECK ("assignee_id" = current_setting('app.user_id', true));

CREATE POLICY client_visibility ON "workspace_task_comments" AS RESTRICTIVE
  USING (workspace_is_staff(current_setting('app.user_id', true)));
CREATE POLICY workspace_assignee_read ON "workspace_task_comments" FOR SELECT
  USING (workspace_is_task_assignee("task_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_assignee_post ON "workspace_task_comments" FOR INSERT
  WITH CHECK (
    workspace_is_task_assignee("task_id", current_setting('app.user_id', true))
    AND "author_id" = current_setting('app.user_id', true)
  );

-- Files: project members read them and upload internal ones; clients only reach client-shared files and files of
-- published deliverables (the sub-select runs under the caller's RLS, so an unpublished version is invisible).
CREATE POLICY workspace_assigned_staff ON "workspace_files" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_assigned_upload ON "workspace_files" FOR INSERT
  WITH CHECK (
    workspace_is_assigned("project_id", current_setting('app.user_id', true))
    AND "uploaded_by" = current_setting('app.user_id', true)
    AND "visibility" = 'internal'
  );
CREATE POLICY client_visibility ON "workspace_files" AS RESTRICTIVE
  USING (
    "visibility" = 'client'
    OR workspace_is_staff(current_setting('app.user_id', true))
    OR ("visibility" = 'deliverable' AND EXISTS (
          SELECT 1 FROM "workspace_deliverable_versions" v WHERE v."file_id" = "workspace_files"."id"))
  );

-- Deliverables: members read them; clients only once published.
CREATE POLICY workspace_assigned_staff ON "workspace_deliverables" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY client_visibility ON "workspace_deliverables" AS RESTRICTIVE
  USING ("published_at" IS NOT NULL OR workspace_is_staff(current_setting('app.user_id', true)));

CREATE POLICY workspace_assigned_staff ON "workspace_deliverable_versions" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY client_visibility ON "workspace_deliverable_versions" AS RESTRICTIVE
  USING (EXISTS (SELECT 1 FROM "workspace_deliverables" d WHERE d."id" = "workspace_deliverable_versions"."deliverable_id"));

-- Feedback: clients post on visible deliverables, as themselves.
CREATE POLICY workspace_assigned_staff ON "workspace_deliverable_feedback" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY client_visibility ON "workspace_deliverable_feedback" AS RESTRICTIVE
  USING (EXISTS (SELECT 1 FROM "workspace_deliverables" d WHERE d."id" = "workspace_deliverable_feedback"."deliverable_id"));
CREATE POLICY feedback_author ON "workspace_deliverable_feedback" AS RESTRICTIVE FOR INSERT
  WITH CHECK ("author_id" = current_setting('app.user_id', true));

-- Requests: clients submit as themselves; a new request always starts as submitted.
CREATE POLICY request_submitter ON "workspace_requests" AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    workspace_is_staff(current_setting('app.user_id', true))
    OR ("created_by" = current_setting('app.user_id', true) AND "status" = 'submitted')
  );
