-- Workspace: files can be edited (name, description, who sees it, which milestone or task they belong to), and the
-- database keeps them consistent whatever the application does:
--
--   * what a file IS never changes: its bytes (core_file_id), project, organization, uploader and request;
--     replacing the content means uploading a new file / a new deliverable version
--   * a file inside a deliverable version stays visible to the client (a version they saw cannot be hidden)
--   * a file's task, milestone and request belong to the same project as the file
--   * a name is never blank and has a sane length; a description has a sane length

ALTER TABLE "workspace_files"
  ADD CONSTRAINT "workspace_files_name_check" CHECK (length(btrim("name")) BETWEEN 1 AND 255),
  ADD CONSTRAINT "workspace_files_description_check" CHECK (length("description") <= 2000);

-- SECURITY DEFINER so the checks see the linked rows even where the caller's row-level security would hide them
-- (a hidden row must not make a consistent link look inconsistent, or the other way round).
CREATE OR REPLACE FUNCTION workspace_files_consistency() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE linked_project TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."core_file_id" <> OLD."core_file_id" THEN
      RAISE EXCEPTION 'workspace_files: the content of a file cannot be replaced; upload a new file instead' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."project_id" IS DISTINCT FROM OLD."project_id" OR NEW."organization_id" <> OLD."organization_id"
       OR NEW."uploaded_by" <> OLD."uploaded_by" OR NEW."request_id" IS DISTINCT FROM OLD."request_id"
       OR NEW."created_at" <> OLD."created_at" THEN
      RAISE EXCEPTION 'workspace_files: a file cannot move to another project, company, request or uploader' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."visibility" = 'deliverable' AND NEW."visibility" <> 'deliverable' THEN
      RAISE EXCEPTION 'workspace_files: a file in a deliverable version stays part of that deliverable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."visibility" = 'internal' AND EXISTS (SELECT 1 FROM "workspace_deliverable_versions" v WHERE v."file_id" = NEW."id") THEN
    RAISE EXCEPTION 'workspace_files: a file used by a deliverable version cannot be made internal' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."task_id" IS NOT NULL THEN
    SELECT "project_id" INTO linked_project FROM "workspace_tasks" WHERE "id" = NEW."task_id";
    IF linked_project IS DISTINCT FROM NEW."project_id" THEN
      RAISE EXCEPTION 'workspace_files: the task belongs to another project' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW."milestone_id" IS NOT NULL THEN
    SELECT "project_id" INTO linked_project FROM "workspace_milestones" WHERE "id" = NEW."milestone_id";
    IF linked_project IS DISTINCT FROM NEW."project_id" THEN
      RAISE EXCEPTION 'workspace_files: the milestone belongs to another project' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW."request_id" IS NOT NULL THEN
    SELECT "project_id" INTO linked_project FROM "workspace_requests" WHERE "id" = NEW."request_id";
    IF linked_project IS DISTINCT FROM NEW."project_id" THEN
      RAISE EXCEPTION 'workspace_files: the request belongs to another project' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."task_id" IS NOT NULL OR NEW."milestone_id" IS NOT NULL THEN
      RAISE EXCEPTION 'workspace_files: a request attachment is not attached to a task or milestone' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER workspace_files_consistency
  BEFORE INSERT OR UPDATE ON "workspace_files"
  FOR EACH ROW EXECUTE FUNCTION workspace_files_consistency();
