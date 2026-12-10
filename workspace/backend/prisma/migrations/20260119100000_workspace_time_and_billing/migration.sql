-- Workspace: time tracking and invoices.
--
-- Time entries: who worked how long on which project (and task), on which day; a running timer is an entry with
-- started_at and no ended_at. Invoices: per client company, with lines; billable time becomes invoice lines.
-- The database keeps it consistent:
--   * one running timer per person; 1 minute to 24 hours per entry; the task is on the entry's project
--   * time on an invoice is frozen (until that invoice is voided, which releases it)
--   * invoice status only moves draft -> sent -> paid, or draft/sent -> void; paid and void are final
--   * lines change only while the invoice is a draft; totals are recalculated here, never trusted from outside
--   * invoice numbers are unique and given when an invoice is sent; due date >= issue date; tax 0..100 %
--   * clients see their company's invoices once sent (never drafts) and never see time entries

-- ── Invoices ────────────────────────────────────────────────────────────────
CREATE TABLE "workspace_invoices" (
  "id"              TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,                 -- the client company's organization
  "company_id"      TEXT NOT NULL,
  "project_id"      TEXT,
  "number"          TEXT,                          -- AUR-2026-0001, given when sent
  "status"          TEXT NOT NULL DEFAULT 'draft',
  "currency"        TEXT NOT NULL DEFAULT 'EGP',
  "issue_date"      DATE NOT NULL DEFAULT CURRENT_DATE,
  "due_date"        DATE NOT NULL DEFAULT (CURRENT_DATE + 14),
  "tax_rate"        NUMERIC(5,2) NOT NULL DEFAULT 14,
  "subtotal"        NUMERIC(14,2) NOT NULL DEFAULT 0,
  "tax_amount"      NUMERIC(14,2) NOT NULL DEFAULT 0,
  "total"           NUMERIC(14,2) NOT NULL DEFAULT 0,
  "notes"           TEXT NOT NULL DEFAULT '',
  "created_by"      TEXT NOT NULL,
  "sent_at"         TIMESTAMPTZ,
  "paid_at"         TIMESTAMPTZ,
  "voided_at"       TIMESTAMPTZ,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "workspace_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_invoices_status_check" CHECK ("status" IN ('draft', 'sent', 'paid', 'void')),
  CONSTRAINT "workspace_invoices_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "workspace_invoices_dates_check" CHECK ("due_date" >= "issue_date"),
  CONSTRAINT "workspace_invoices_tax_check" CHECK ("tax_rate" >= 0 AND "tax_rate" <= 100),
  CONSTRAINT "workspace_invoices_number_check" CHECK (("status" = 'draft') OR "number" IS NOT NULL),
  CONSTRAINT "workspace_invoices_notes_check" CHECK (length("notes") <= 4000),
  CONSTRAINT "workspace_invoices_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_invoices_company_fk" FOREIGN KEY ("company_id") REFERENCES "workspace_companies" ("id") ON DELETE RESTRICT,
  CONSTRAINT "workspace_invoices_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "workspace_invoices_number_key" ON "workspace_invoices" ("number") WHERE "number" IS NOT NULL;
CREATE INDEX "workspace_invoices_company_idx" ON "workspace_invoices" ("company_id", "status");
CREATE TRIGGER workspace_invoices_set_updated_at BEFORE UPDATE ON "workspace_invoices" FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();

CREATE TABLE "workspace_invoice_items" (
  "id"              TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "invoice_id"      TEXT NOT NULL,
  "position"        INTEGER NOT NULL DEFAULT 0,
  "description"     TEXT NOT NULL,
  "quantity"        NUMERIC(10,2) NOT NULL DEFAULT 1,
  "unit_price"      NUMERIC(14,2) NOT NULL DEFAULT 0,
  "amount"          NUMERIC(14,2) GENERATED ALWAYS AS (round("quantity" * "unit_price", 2)) STORED,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "workspace_invoice_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_invoice_items_description_check" CHECK (length(btrim("description")) BETWEEN 1 AND 500),
  CONSTRAINT "workspace_invoice_items_quantity_check" CHECK ("quantity" > 0 AND "quantity" <= 100000),
  CONSTRAINT "workspace_invoice_items_price_check" CHECK ("unit_price" >= 0 AND "unit_price" <= 100000000),
  CONSTRAINT "workspace_invoice_items_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_invoice_items_invoice_fk" FOREIGN KEY ("invoice_id") REFERENCES "workspace_invoices" ("id") ON DELETE CASCADE
);
CREATE INDEX "workspace_invoice_items_invoice_idx" ON "workspace_invoice_items" ("invoice_id", "position");

-- ── Time entries ────────────────────────────────────────────────────────────
CREATE TABLE "workspace_time_entries" (
  "id"              TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,                 -- the project's (client company's) organization
  "project_id"      TEXT NOT NULL,
  "task_id"         TEXT,
  "user_id"         TEXT NOT NULL,
  "work_date"       DATE NOT NULL DEFAULT CURRENT_DATE,
  "minutes"         INTEGER NOT NULL DEFAULT 0,
  "started_at"      TIMESTAMPTZ,                   -- a timer: started_at set, ended_at null while running
  "ended_at"        TIMESTAMPTZ,
  "note"            TEXT NOT NULL DEFAULT '',
  "billable"        BOOLEAN NOT NULL DEFAULT true,
  "invoice_id"      TEXT,
  "invoice_item_id" TEXT,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "workspace_time_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_time_entries_minutes_check" CHECK ("minutes" BETWEEN 0 AND 1440),
  CONSTRAINT "workspace_time_entries_done_check" CHECK (("started_at" IS NOT NULL AND "ended_at" IS NULL) OR "minutes" >= 1),
  CONSTRAINT "workspace_time_entries_timer_check" CHECK ("ended_at" IS NULL OR ("started_at" IS NOT NULL AND "ended_at" >= "started_at")),
  CONSTRAINT "workspace_time_entries_note_check" CHECK (length("note") <= 2000),
  CONSTRAINT "workspace_time_entries_invoice_check" CHECK (("invoice_id" IS NULL) = ("invoice_item_id" IS NULL)),
  CONSTRAINT "workspace_time_entries_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_time_entries_project_fk" FOREIGN KEY ("project_id") REFERENCES "workspace_projects" ("id") ON DELETE CASCADE,
  CONSTRAINT "workspace_time_entries_task_fk" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks" ("id") ON DELETE SET NULL,
  CONSTRAINT "workspace_time_entries_user_fk" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
  CONSTRAINT "workspace_time_entries_invoice_fk" FOREIGN KEY ("invoice_id") REFERENCES "workspace_invoices" ("id") ON DELETE RESTRICT,
  CONSTRAINT "workspace_time_entries_item_fk" FOREIGN KEY ("invoice_item_id") REFERENCES "workspace_invoice_items" ("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "workspace_time_entries_one_running" ON "workspace_time_entries" ("user_id") WHERE "started_at" IS NOT NULL AND "ended_at" IS NULL;
CREATE INDEX "workspace_time_entries_project_idx" ON "workspace_time_entries" ("project_id", "work_date");
CREATE INDEX "workspace_time_entries_user_idx" ON "workspace_time_entries" ("user_id", "work_date");
CREATE INDEX "workspace_time_entries_invoice_idx" ON "workspace_time_entries" ("invoice_id");
CREATE TRIGGER workspace_time_entries_set_updated_at BEFORE UPDATE ON "workspace_time_entries" FOR EACH ROW EXECUTE FUNCTION auric_set_updated_at();

-- ── Consistency triggers (SECURITY DEFINER: see linked rows whatever the caller's row-level security) ─────
CREATE OR REPLACE FUNCTION workspace_time_entries_consistency() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE linked TEXT;
BEGIN
  IF NEW."task_id" IS NOT NULL THEN
    SELECT "project_id" INTO linked FROM "workspace_tasks" WHERE "id" = NEW."task_id";
    IF linked IS DISTINCT FROM NEW."project_id" THEN
      RAISE EXCEPTION 'workspace_time_entries: the task belongs to another project' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."invoice_id" IS NOT NULL AND NEW."invoice_id" IS NOT NULL AND (
       NEW."minutes" <> OLD."minutes" OR NEW."work_date" <> OLD."work_date" OR NEW."project_id" <> OLD."project_id"
       OR NEW."task_id" IS DISTINCT FROM OLD."task_id" OR NEW."user_id" <> OLD."user_id" OR NEW."billable" <> OLD."billable") THEN
    RAISE EXCEPTION 'workspace_time_entries: time on an invoice cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."invoice_id" IS NOT NULL AND (NEW."billable" = false OR NEW."ended_at" IS NULL AND NEW."started_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'workspace_time_entries: only finished, billable time can be invoiced' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER workspace_time_entries_consistency BEFORE INSERT OR UPDATE ON "workspace_time_entries"
  FOR EACH ROW EXECUTE FUNCTION workspace_time_entries_consistency();

CREATE OR REPLACE FUNCTION workspace_time_entries_no_delete_invoiced() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."invoice_id" IS NOT NULL THEN
    RAISE EXCEPTION 'workspace_time_entries: time on an invoice cannot be deleted' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER workspace_time_entries_no_delete_invoiced BEFORE DELETE ON "workspace_time_entries"
  FOR EACH ROW EXECUTE FUNCTION workspace_time_entries_no_delete_invoiced();

CREATE OR REPLACE FUNCTION workspace_invoices_consistency() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE company_org TEXT; proj_org TEXT;
BEGIN
  SELECT "client_organization_id" INTO company_org FROM "workspace_companies" WHERE "id" = NEW."company_id";
  IF company_org IS DISTINCT FROM NEW."organization_id" THEN
    RAISE EXCEPTION 'workspace_invoices: the invoice belongs to its company''s organization' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."project_id" IS NOT NULL THEN
    SELECT "organization_id" INTO proj_org FROM "workspace_projects" WHERE "id" = NEW."project_id";
    IF proj_org IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'workspace_invoices: the project belongs to another company' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."company_id" <> OLD."company_id" OR NEW."organization_id" <> OLD."organization_id" THEN
      RAISE EXCEPTION 'workspace_invoices: an invoice cannot move to another company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" <> OLD."status" AND NOT (
         (OLD."status" = 'draft' AND NEW."status" IN ('sent', 'void'))
      OR (OLD."status" = 'sent' AND NEW."status" IN ('paid', 'void'))) THEN
      RAISE EXCEPTION 'workspace_invoices: an invoice cannot go from % to %', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."status" <> 'draft' AND (
         NEW."currency" <> OLD."currency" OR NEW."tax_rate" <> OLD."tax_rate" OR NEW."issue_date" <> OLD."issue_date"
      OR NEW."due_date" <> OLD."due_date" OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
      OR NEW."number" IS DISTINCT FROM OLD."number" OR NEW."subtotal" <> OLD."subtotal" OR NEW."total" <> OLD."total") THEN
      RAISE EXCEPTION 'workspace_invoices: a sent invoice cannot be changed; void it and make a new one' USING ERRCODE = 'check_violation';
    END IF;
    -- Voiding releases the time it billed, so it can be billed again.
    IF NEW."status" = 'void' AND OLD."status" <> 'void' THEN
      UPDATE "workspace_time_entries" SET "invoice_id" = NULL, "invoice_item_id" = NULL WHERE "invoice_id" = NEW."id";
    END IF;
  END IF;
  -- Totals always follow the lines and the tax rate.
  IF NEW."status" = 'draft' THEN
    NEW."subtotal" := COALESCE((SELECT sum("amount") FROM "workspace_invoice_items" WHERE "invoice_id" = NEW."id"), 0);
    NEW."tax_amount" := round(NEW."subtotal" * NEW."tax_rate" / 100, 2);
    NEW."total" := NEW."subtotal" + NEW."tax_amount";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER workspace_invoices_consistency BEFORE INSERT OR UPDATE ON "workspace_invoices"
  FOR EACH ROW EXECUTE FUNCTION workspace_invoices_consistency();

CREATE OR REPLACE FUNCTION workspace_invoice_items_consistency() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv RECORD; target TEXT;
BEGIN
  target := COALESCE(NEW."invoice_id", OLD."invoice_id");
  SELECT "status", "organization_id" INTO inv FROM "workspace_invoices" WHERE "id" = target;
  IF inv."status" IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'workspace_invoice_items: only a draft invoice''s lines can change' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW."organization_id" <> inv."organization_id" THEN
      RAISE EXCEPTION 'workspace_invoice_items: a line belongs to its invoice''s company' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW."invoice_id" <> OLD."invoice_id" THEN
      RAISE EXCEPTION 'workspace_invoice_items: a line cannot move to another invoice' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER workspace_invoice_items_consistency BEFORE INSERT OR UPDATE OR DELETE ON "workspace_invoice_items"
  FOR EACH ROW EXECUTE FUNCTION workspace_invoice_items_consistency();

-- After a line changes, recalculate its invoice (a no-op update fires the invoice trigger above).
CREATE OR REPLACE FUNCTION workspace_invoice_items_recalc() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE "workspace_invoices" SET "updated_at" = now() WHERE "id" = COALESCE(NEW."invoice_id", OLD."invoice_id");
  RETURN NULL;
END $$;
CREATE TRIGGER workspace_invoice_items_recalc AFTER INSERT OR UPDATE OR DELETE ON "workspace_invoice_items"
  FOR EACH ROW EXECUTE FUNCTION workspace_invoice_items_recalc();

-- ── Row-level security ──────────────────────────────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['workspace_invoices', 'workspace_invoice_items', 'workspace_time_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (organization_id = current_setting(''app.organization_id'', true))
         WITH CHECK (organization_id = current_setting(''app.organization_id'', true))', t);
    EXECUTE format(
      'CREATE POLICY workspace_admin_access ON %I
         USING (workspace_is_admin(current_setting(''app.user_id'', true)))
         WITH CHECK (workspace_is_admin(current_setting(''app.user_id'', true)))', t);
    EXECUTE format(
      'CREATE POLICY client_no_write ON %I AS RESTRICTIVE FOR ALL
         USING (true)
         WITH CHECK (workspace_is_staff(current_setting(''app.user_id'', true)))', t);
  END LOOP;
END $$;

-- Clients: their company's invoices once sent (not drafts), and their lines. Never time.
CREATE POLICY client_visibility ON "workspace_invoices" AS RESTRICTIVE
  USING ("status" <> 'draft' OR workspace_is_staff(current_setting('app.user_id', true)));
CREATE POLICY client_visibility ON "workspace_invoice_items" AS RESTRICTIVE
  USING (EXISTS (SELECT 1 FROM "workspace_invoices" i WHERE i."id" = "workspace_invoice_items"."invoice_id"));
CREATE POLICY client_visibility ON "workspace_time_entries" AS RESTRICTIVE
  USING (workspace_is_staff(current_setting('app.user_id', true)));

-- Staff: their own time on projects they are on; managers: all time on their projects.
CREATE POLICY workspace_own_time ON "workspace_time_entries"
  USING ("user_id" = current_setting('app.user_id', true) AND workspace_is_assigned("project_id", current_setting('app.user_id', true)))
  WITH CHECK ("user_id" = current_setting('app.user_id', true) AND workspace_is_assigned("project_id", current_setting('app.user_id', true)));
CREATE POLICY workspace_manager_time ON "workspace_time_entries"
  USING (workspace_is_manager("project_id", current_setting('app.user_id', true)))
  WITH CHECK (workspace_is_manager("project_id", current_setting('app.user_id', true)));
