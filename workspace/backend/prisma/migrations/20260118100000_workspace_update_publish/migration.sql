-- Workspace: a project's manager can share an internal update with the client later ("publish" a draft).
--
-- Before this, updates could only be made client-visible at the moment they were posted, so an internal update
-- (for example one written by a team member) could never reach the client. Admins already had full access; this
-- lets the project's manager UPDATE updates on the projects they manage. The service only ever sets
-- published_at / published_by through this path.

CREATE POLICY workspace_manager_update ON "workspace_updates" FOR UPDATE
  USING (workspace_is_manager("project_id", current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_manager("project_id", current_setting('app.user_id', true)));
