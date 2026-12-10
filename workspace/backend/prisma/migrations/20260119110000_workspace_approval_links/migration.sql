-- Workspace: client approvals by email link. When a deliverable is published (or gets a new version), each person at
-- the client company receives their own link to approve it or ask for changes without signing in. The link is the
-- credential, so only its SHA-256 hash is stored; it works once, expires, and is tied to one deliverable version.
-- Answers are stored as ordinary deliverable feedback from that person.

CREATE TABLE "workspace_approval_links" (
  "id"              TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,                 -- the client company's organization
  "project_id"      TEXT NOT NULL,
  "deliverable_id"  TEXT NOT NULL,
  "version_no"      INTEGER NOT NULL,
  "user_id"         TEXT NOT NULL,                 -- the client user the link was made for
  "token_hash"      TEXT NOT NULL,
  "expires_at"      TIMESTAMPTZ NOT NULL,
  "used_at"         TIMESTAMPTZ,
  "revoked_at"      TIMESTAMPTZ,
  "decision"        TEXT,
  "feedback_id"     TEXT,
  "created_by"      TEXT NOT NULL,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "workspace_approval_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_approval_links_decision_check" CHECK ("decision" IS NULL OR "decision" IN ('approved', 'changes_requested')),
  CONSTRAINT "workspace_approval_links_used_check" CHECK (("used_at" IS NULL) = ("decision" IS NULL)),
  CONSTRAINT "workspace_approval_links_version_check" CHECK ("version_no" >= 1),
  CONSTRAINT "workspace_approval_links_expiry_check" CHECK ("expires_at" > "created_at"),
  CONSTRAINT "workspace_approval_links_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_approval_links_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_approval_links_deliverable_fk" FOREIGN KEY ("deliverable_id") REFERENCES "workspace_deliverables" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_approval_links_user_fk" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_approval_links_feedback_fk" FOREIGN KEY ("feedback_id") REFERENCES "workspace_deliverable_feedback" ("id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "workspace_approval_links_token_key" ON "workspace_approval_links" ("token_hash");
CREATE INDEX "workspace_approval_links_deliverable_idx" ON "workspace_approval_links" ("deliverable_id", "user_id");

-- Only staff ever read these (admins, and the project's manager); the public approval page reaches a link only by
-- its token, through the system connection.
ALTER TABLE "workspace_approval_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workspace_approval_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_admin_access ON "workspace_approval_links"
  USING (workspace_is_admin(current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_admin(current_setting('app.user_id', true)));
CREATE POLICY workspace_manager_access ON "workspace_approval_links"
  USING (workspace_is_manager("project_id", current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_manager("project_id", current_setting('app.user_id', true)));
