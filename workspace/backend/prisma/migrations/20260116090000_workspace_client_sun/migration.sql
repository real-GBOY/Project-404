-- AURIC Workspace — the Client Sun.
--
-- Every client project is a sun: the core lights when the contract is signed, and twelve rays are twelve
-- milestones in four phases of three (Dawn, Rise, Noon, Radiate). A ray lights when its deliverable has
-- actually shipped (the client approved it); a ray with no deliverable lights when its milestone is complete.
-- Longer rays mark the core services the client bought. Projects are numbered as AURIC missions.
--
-- Additive only: new nullable columns, a trigger and a backfill. No existing data changes meaning.

-- ── Projects: mission number, contract date, core services ─────────────────
ALTER TABLE "workspace_projects"
  ADD COLUMN "mission_no"          INTEGER,
  ADD COLUMN "contract_signed_on"  DATE,
  ADD COLUMN "core_services"       JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "workspace_projects"
  ADD CONSTRAINT "workspace_projects_core_services_check" CHECK (jsonb_typeof("core_services") = 'array'),
  ADD CONSTRAINT "workspace_projects_mission_no_check" CHECK ("mission_no" IS NULL OR "mission_no" >= 1);

-- Mission numbers run across every client (MISSION 001, 002, ...), so they are assigned by a SECURITY DEFINER
-- trigger that can see past row-level security, serialised by an advisory lock.
CREATE OR REPLACE FUNCTION workspace_assign_mission_no()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.mission_no IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('workspace-mission-no'));
    SELECT COALESCE(MAX(mission_no), 0) + 1 INTO NEW.mission_no FROM workspace_projects;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER workspace_projects_mission_no BEFORE INSERT ON "workspace_projects"
  FOR EACH ROW EXECUTE FUNCTION workspace_assign_mission_no();

-- Backfill existing projects in the order they were created.
WITH numbered AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, id) AS n FROM "workspace_projects"
)
UPDATE "workspace_projects" p SET "mission_no" = numbered.n FROM numbered WHERE numbered.id = p.id;

CREATE UNIQUE INDEX "workspace_projects_mission_no_uq" ON "workspace_projects" ("mission_no");

-- ── Milestones: which ray, which service, which deliverable ships it ───────
ALTER TABLE "workspace_milestones"
  ADD COLUMN "ray"             SMALLINT,
  ADD COLUMN "service"         TEXT,
  ADD COLUMN "deliverable_id"  TEXT;

ALTER TABLE "workspace_milestones"
  ADD CONSTRAINT "workspace_milestones_ray_check" CHECK ("ray" IS NULL OR "ray" BETWEEN 1 AND 12),
  ADD CONSTRAINT "workspace_milestones_service_check"
    CHECK ("service" IS NULL OR "service" IN ('media', 'pr', 'ai', 'software', 'design', 'strategy', 'content')),
  ADD CONSTRAINT "workspace_milestones_deliverable_fk" FOREIGN KEY ("organization_id", "deliverable_id")
    REFERENCES "workspace_deliverables" ("organization_id", "id") ON DELETE SET NULL ("deliverable_id");

-- One milestone per ray per project.
CREATE UNIQUE INDEX "workspace_milestones_ray_uq" ON "workspace_milestones" ("organization_id", "project_id", "ray")
  WHERE "ray" IS NOT NULL;

-- ── Directory: the sun at a glance, for Mission Control ────────────────────
ALTER TABLE "workspace_project_directory"
  ADD COLUMN "mission_no"    INTEGER,
  ADD COLUMN "rays_lit"      INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "rays_total"    INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "core_lit"      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "sun_complete"  BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "workspace_project_directory"
  ADD CONSTRAINT "workspace_project_directory_rays_check" CHECK ("rays_lit" BETWEEN 0 AND 12 AND "rays_total" BETWEEN 0 AND 12);
