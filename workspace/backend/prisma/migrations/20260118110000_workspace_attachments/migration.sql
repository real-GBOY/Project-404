-- Workspace: file attachments on requests and milestones, and requests visible to the project's team.
--
-- 1. A file can belong to a request (attachments the client sends with it) or to a milestone. A request that is
--    about a new service has no project yet, so a file now needs a project OR a request.
-- 2. Clients may attach files only to requests they created themselves, and those files are always client-visible.
-- 3. The people working on a project (its team) read the requests on that project, not only its manager.

ALTER TABLE "workspace_files"
  ALTER COLUMN "project_id" DROP NOT NULL,
  ADD COLUMN "request_id" TEXT,
  ADD COLUMN "milestone_id" TEXT,
  ADD CONSTRAINT "workspace_files_request_fk" FOREIGN KEY ("request_id") REFERENCES "workspace_requests" ("id") ON DELETE CASCADE,
  ADD CONSTRAINT "workspace_files_milestone_fk" FOREIGN KEY ("milestone_id") REFERENCES "workspace_milestones" ("id") ON DELETE SET NULL,
  ADD CONSTRAINT "workspace_files_owner_check" CHECK ("project_id" IS NOT NULL OR "request_id" IS NOT NULL);

CREATE INDEX "workspace_files_request_idx" ON "workspace_files" ("request_id");
CREATE INDEX "workspace_files_milestone_idx" ON "workspace_files" ("milestone_id");

-- Clients add files only to their own requests, shared with their company (never internal, never elsewhere).
CREATE POLICY client_attach ON "workspace_files" AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    workspace_is_staff(current_setting('app.user_id', true))
    OR (
      "request_id" IS NOT NULL
      AND "milestone_id" IS NULL
      AND "task_id" IS NULL
      AND "visibility" = 'client'
      AND "uploaded_by" = current_setting('app.user_id', true)
      AND EXISTS (
        SELECT 1 FROM "workspace_requests" r
         WHERE r."id" = "workspace_files"."request_id"
           AND r."created_by" = current_setting('app.user_id', true)
      )
    )
  );

-- The project's team reads the requests on their projects.
CREATE POLICY workspace_assigned_staff ON "workspace_requests" FOR SELECT
  USING ("project_id" IS NOT NULL AND workspace_is_assigned("project_id", current_setting('app.user_id', true)));
