-- AURIC Workspace v2 — simplified product scope (see workspace/SCOPE.md).
--
-- Keeps: companies, projects, project team, milestones, client updates. Adds: invitations, and two RLS policies
-- that let AURIC staff work from the AURIC organization (admins: every company; team members: their assigned
-- projects). Drops the v1 modules the product no longer has. The dropped tables held only local demo data.

-- ===========================================================================
-- 1. Drop v1 modules that are out of scope
-- ===========================================================================
DROP TABLE IF EXISTS "workspace_request_attachments" CASCADE;
DROP TABLE IF EXISTS "workspace_request_events" CASCADE;
DROP TABLE IF EXISTS "workspace_deliverable_decisions" CASCADE;
DROP TABLE IF EXISTS "workspace_deliverable_versions" CASCADE;
DROP TABLE IF EXISTS "workspace_requests" CASCADE;
DROP TABLE IF EXISTS "workspace_deliverables" CASCADE;
DROP TABLE IF EXISTS "workspace_activity" CASCADE;
DROP TABLE IF EXISTS "workspace_tasks" CASCADE;
DROP TABLE IF EXISTS "workspace_phases" CASCADE;
DROP TABLE IF EXISTS "workspace_internal_notes" CASCADE;
DROP TABLE IF EXISTS "workspace_project_directory" CASCADE;

-- ===========================================================================
-- 2. Companies (the AURIC-side record of each client company)
-- ===========================================================================
ALTER TABLE "workspace_clients" RENAME TO "workspace_companies";
ALTER TABLE "workspace_companies"
  ADD COLUMN "website"        TEXT NOT NULL DEFAULT '',
  ADD COLUMN "contact_email"  TEXT NOT NULL DEFAULT '',
  ADD COLUMN "phone"          TEXT NOT NULL DEFAULT '',
  ADD COLUMN "notes"          TEXT NOT NULL DEFAULT '',
  ALTER COLUMN "account_manager_id" DROP NOT NULL;

-- ===========================================================================
-- 3. Projects
-- ===========================================================================
ALTER TABLE "workspace_projects" RENAME COLUMN "summary" TO "description";
ALTER TABLE "workspace_projects" RENAME COLUMN "owner_user_id" TO "lead_user_id";
ALTER TABLE "workspace_projects" ALTER COLUMN "lead_user_id" DROP NOT NULL;

-- Overview: a free text field; the old objectives list becomes its bullet lines.
ALTER TABLE "workspace_projects" ADD COLUMN "overview" TEXT NOT NULL DEFAULT '';
UPDATE "workspace_projects" p
   SET "overview" = COALESCE((SELECT string_agg('• ' || o, E'\n') FROM jsonb_array_elements_text(p."objectives") AS o), '');
ALTER TABLE "workspace_projects" DROP COLUMN "objectives";

-- Progress: set by the admin, always present.
ALTER TABLE "workspace_projects" ADD COLUMN "progress_pct" INTEGER NOT NULL DEFAULT 0;
UPDATE "workspace_projects" SET "progress_pct" = COALESCE("manual_progress_pct", 0);
ALTER TABLE "workspace_projects" DROP COLUMN "manual_progress_pct";
ALTER TABLE "workspace_projects"
  ADD CONSTRAINT "workspace_projects_progress_pct_check" CHECK ("progress_pct" BETWEEN 0 AND 100);

-- Status: planning, in progress, on hold, completed.
ALTER TABLE "workspace_projects" DROP CONSTRAINT "workspace_projects_status_check";
UPDATE "workspace_projects" SET "status" = CASE "status"
  WHEN 'complete' THEN 'completed'
  WHEN 'waiting' THEN 'on_hold'
  ELSE 'in_progress' END;
ALTER TABLE "workspace_projects" ALTER COLUMN "status" SET DEFAULT 'planning';
ALTER TABLE "workspace_projects"
  ADD CONSTRAINT "workspace_projects_status_check" CHECK ("status" IN ('planning', 'in_progress', 'on_hold', 'completed'));

-- The hand-planned sun is gone (the sun now follows progress).
ALTER TABLE "workspace_projects" DROP COLUMN IF EXISTS "contract_signed_on";
ALTER TABLE "workspace_projects" DROP COLUMN IF EXISTS "core_services";

-- ===========================================================================
-- 4. Project team: AURIC staff only, with their responsibility on the project
-- ===========================================================================
DELETE FROM "workspace_project_members" WHERE "kind" = 'client';
ALTER TABLE "workspace_project_members" DROP COLUMN "kind";
ALTER TABLE "workspace_project_members" RENAME COLUMN "member_role" TO "responsibility";

-- ===========================================================================
-- 5. Milestones: title, due date, done
-- ===========================================================================
ALTER TABLE "workspace_milestones" DROP COLUMN IF EXISTS "phase_id";
ALTER TABLE "workspace_milestones" DROP COLUMN IF EXISTS "ray";
ALTER TABLE "workspace_milestones" DROP COLUMN IF EXISTS "service";
ALTER TABLE "workspace_milestones" DROP COLUMN IF EXISTS "deliverable_id";

-- ===========================================================================
-- 6. Invitations (AURIC org): an account is activated by setting a password from the link
-- ===========================================================================
CREATE TABLE "workspace_invitations" (
  "id"                      TEXT NOT NULL,
  "organization_id"         TEXT NOT NULL,
  "user_id"                 TEXT NOT NULL,
  "target_organization_id"  TEXT NOT NULL,
  "role_key"                TEXT NOT NULL,
  "email"                   TEXT NOT NULL,
  "token_hash"              TEXT NOT NULL,
  "expires_at"              TIMESTAMPTZ(6) NOT NULL,
  "accepted_at"             TIMESTAMPTZ(6),
  "revoked_at"              TIMESTAMPTZ(6),
  "created_by"              TEXT NOT NULL,
  "created_at"              TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_invitations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_invitations_token_uq" UNIQUE ("token_hash"),
  CONSTRAINT "workspace_invitations_role_check" CHECK ("role_key" IN ('workspace_admin', 'team_member', 'client_user')),
  CONSTRAINT "workspace_invitations_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_invitations_target_fk" FOREIGN KEY ("target_organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_invitations_user_fk" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE
);
CREATE INDEX "workspace_invitations_user_idx" ON "workspace_invitations" ("organization_id", "user_id");
CREATE TRIGGER workspace_invitations_internal_org BEFORE INSERT ON "workspace_invitations"
  FOR EACH ROW EXECUTE FUNCTION workspace_require_internal_org();
ALTER TABLE "workspace_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workspace_invitations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "workspace_invitations"
  USING ("organization_id" = current_setting('app.organization_id', true))
  WITH CHECK ("organization_id" = current_setting('app.organization_id', true));

-- ===========================================================================
-- 7. Staff reach across companies, enforced by the database
-- ===========================================================================
-- An AURIC admin: holds the workspace_admin role in the internal AURIC organization.
CREATE OR REPLACE FUNCTION workspace_is_admin(uid TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT uid IS NOT NULL AND uid <> '' AND EXISTS (
    SELECT 1
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      JOIN organizations o ON o.id = ur.organization_id
      JOIN users u ON u.id = ur.user_id
     WHERE ur.user_id = uid
       AND r.key = 'workspace_admin'
       AND o.settings ->> 'workspaceKind' = 'internal'
       AND u.status = 'active'
  );
$$;

-- On this project's team? SECURITY DEFINER so policies on the team table can ask without recursing.
CREATE OR REPLACE FUNCTION workspace_is_assigned(pid TEXT, uid TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT uid IS NOT NULL AND uid <> '' AND EXISTS (
    SELECT 1 FROM workspace_project_members m
      JOIN users u ON u.id = m.user_id
     WHERE m.project_id = pid AND m.user_id = uid AND u.status = 'active'
  );
$$;

-- Admins: read and write every company's workspace rows.
CREATE POLICY workspace_admin_access ON "workspace_projects"
  USING (workspace_is_admin(current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_admin(current_setting('app.user_id', true)));
CREATE POLICY workspace_admin_access ON "workspace_project_members"
  USING (workspace_is_admin(current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_admin(current_setting('app.user_id', true)));
CREATE POLICY workspace_admin_access ON "workspace_milestones"
  USING (workspace_is_admin(current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_admin(current_setting('app.user_id', true)));
CREATE POLICY workspace_admin_access ON "workspace_updates"
  USING (workspace_is_admin(current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_admin(current_setting('app.user_id', true)));

-- Team members: read what belongs to projects they are assigned to; post updates there.
CREATE POLICY workspace_assigned_staff ON "workspace_projects" FOR SELECT
  USING (workspace_is_assigned("id", current_setting('app.user_id', true)));
CREATE POLICY workspace_assigned_staff ON "workspace_project_members" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_assigned_staff ON "workspace_milestones" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_assigned_staff ON "workspace_updates" FOR SELECT
  USING (workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_assigned_staff_post ON "workspace_updates" FOR INSERT
  WITH CHECK (
    workspace_is_assigned("project_id", current_setting('app.user_id', true))
    AND "author_id" = current_setting('app.user_id', true)
  );
