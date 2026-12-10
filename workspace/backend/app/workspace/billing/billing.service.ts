import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, NotFound, ValidationError } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, namesFor, systemDb } from "../shared/support.js";
import { clientUsersOf } from "../shared/access.js";
import { Notifier } from "../shared/notifier.js";

export const CURRENCIES = ["EGP", "USD", "EUR", "SAR", "AED"] as const;
const iso = (d: unknown) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : typeof d === "string" ? d.slice(0, 10) : null);
const num = (v: unknown) => Number(v ?? 0);

/**
 * Invoices for client companies. Admins create and edit drafts (lines by hand, or tracked billable time), send them
 * (which gives the next number and tells the client), mark them paid, or void them (which releases the billed time).
 * Clients see their company's invoices once sent. The database enforces the status flow, recalculates totals, keeps
 * lines frozen once sent, and freezes billed time.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly notifier: Notifier,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async list(filter: { companyId?: string; status?: string }) {
    return readInTenant(async () => {
      let q = workspaceDb()
        .selectFrom("workspace_invoices as i")
        .leftJoin("workspace_projects as p", "p.id", "i.project_id")
        .select(["i.id", "i.company_id", "i.project_id", "i.number", "i.status", "i.currency", "i.issue_date", "i.due_date", "i.subtotal", "i.tax_amount", "i.total", "i.sent_at", "i.paid_at", "i.created_at", "p.name as project_name"]);
      if (filter.companyId) q = q.where("i.company_id", "=", filter.companyId);
      if (filter.status) q = q.where("i.status", "=", filter.status as never);
      const rows = await q.orderBy("i.created_at", "desc").limit(500).execute();
      const companies = await this.companies(rows.map((r) => r.company_id));
      return rows.map((r) => this.summaryView({ ...r, company_name: companies.get(r.company_id)?.name ?? "" }));
    });
  }

  async get(id: string) {
    return readInTenant(async () => {
      const db = workspaceDb();
      const row = await db
        .selectFrom("workspace_invoices as i")
        .leftJoin("workspace_projects as p", "p.id", "i.project_id")
        .selectAll("i")
        .select(["p.name as project_name"])
        .where("i.id", "=", id)
        .executeTakeFirst();
      if (!row) throw NotFound("workspace.invoice_not_found", "Invoice not found.");
      // The company registry belongs to AURIC's organization; the caller already reached this invoice, so its company's
      // display details are read with system rights (name, email, website only).
      const company = (await this.companies([row.company_id])).get(row.company_id);
      const i = { ...row, company_name: company?.name ?? "", company_email: company?.contactEmail ?? "", company_website: company?.website ?? "" };
      const items = await db.selectFrom("workspace_invoice_items").selectAll().where("invoice_id", "=", id).orderBy("position").orderBy("created_at").execute();
      // Billed time (staff only; clients cannot read time, so this comes back empty for them).
      const time = await db.selectFrom("workspace_time_entries").select(["invoice_item_id", sql<number>`sum(minutes)::int`.as("minutes"), sql<number>`count(*)::int`.as("entries")]).where("invoice_id", "=", id).groupBy("invoice_item_id").execute();
      const names = await namesFor([i.created_by]);
      return {
        ...this.summaryView(i),
        notes: i.notes,
        taxRate: num(i.tax_rate),
        companyEmail: i.company_email,
        companyWebsite: i.company_website,
        createdByName: names.get(i.created_by)?.name ?? "AURIC",
        voidedAt: i.voided_at,
        items: items.map((it) => ({
          id: it.id,
          description: it.description,
          quantity: num(it.quantity),
          unitPrice: num(it.unit_price),
          amount: num(it.amount),
          position: it.position,
          billedMinutes: time.find((t) => t.invoice_item_id === it.id)?.minutes ?? 0,
        })),
      };
    });
  }

  async create(input: { companyId: string; projectId?: string | null; currency?: string; taxRate?: number; issueDate?: string; dueDate?: string; notes?: string }, p: Principal) {
    return this.uow.transaction(async () => {
      const db = workspaceDb();
      const c = await db.selectFrom("workspace_companies").select(["id", "client_organization_id", "name"]).where("id", "=", input.companyId).executeTakeFirst();
      if (!c) throw NotFound("workspace.company_not_found", "Company not found.");
      if (input.projectId) {
        const pr = await db.selectFrom("workspace_projects").select(["id", "organization_id"]).where("id", "=", input.projectId).executeTakeFirst();
        if (!pr || pr.organization_id !== c.client_organization_id) throw NotFound("workspace.project_not_found", "That project is not one of this company's.");
      }
      const row = await db
        .insertInto("workspace_invoices")
        .values({
          id: workspaceId("win"),
          organization_id: c.client_organization_id,
          company_id: c.id,
          project_id: input.projectId ?? null,
          currency: input.currency ?? "EGP",
          tax_rate: input.taxRate ?? 14,
          ...(input.issueDate ? { issue_date: input.issueDate as never } : {}),
          ...(input.dueDate ? { due_date: input.dueDate as never } : {}),
          notes: input.notes?.trim() ?? "",
          created_by: p.userId,
        })
        .returning(["id"])
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.created", resourceType: "workspace_invoice", resourceId: row.id, after: { companyId: c.id } });
      return { id: row.id };
    }).then(async ({ id }) => this.get(id));
  }

  async update(id: string, patch: { projectId?: string | null; currency?: string; taxRate?: number; issueDate?: string; dueDate?: string; notes?: string }, p: Principal) {
    await this.uow.transaction(async () => {
      const inv = await this.requireDraft(id);
      const set = {
        ...(patch.projectId !== undefined ? { project_id: patch.projectId } : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.taxRate !== undefined ? { tax_rate: patch.taxRate } : {}),
        ...(patch.issueDate !== undefined ? { issue_date: patch.issueDate as never } : {}),
        ...(patch.dueDate !== undefined ? { due_date: patch.dueDate as never } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes.trim() } : {}),
      };
      const issue = patch.issueDate ?? iso(inv.issue_date)!;
      const due = patch.dueDate ?? iso(inv.due_date)!;
      if (due < issue) throw ValidationError("workspace.invoice_dates", "The due date can't be before the issue date.");
      if (Object.keys(set).length) await workspaceDb().updateTable("workspace_invoices").set(set).where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.updated", resourceType: "workspace_invoice", resourceId: id, after: set });
    });
    return this.get(id);
  }

  async addItem(id: string, input: { description: string; quantity: number; unitPrice: number }, p: Principal) {
    await this.uow.transaction(async () => {
      const inv = await this.requireDraft(id);
      const position = await this.nextPosition(id);
      await workspaceDb().insertInto("workspace_invoice_items").values({ id: workspaceId("wii"), organization_id: inv.organization_id, invoice_id: id, position, description: input.description.trim(), quantity: input.quantity, unit_price: input.unitPrice }).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.line_added", resourceType: "workspace_invoice", resourceId: id, after: input });
    });
    return this.get(id);
  }

  async updateItem(id: string, itemId: string, patch: { description?: string; quantity?: number; unitPrice?: number }, p: Principal) {
    await this.uow.transaction(async () => {
      await this.requireDraft(id);
      const it = await workspaceDb().selectFrom("workspace_invoice_items").select(["id", "invoice_id"]).where("id", "=", itemId).executeTakeFirst();
      if (!it || it.invoice_id !== id) throw NotFound("workspace.invoice_line_not_found", "Line not found on this invoice.");
      const billed = await this.billedOn(itemId);
      if (billed && patch.quantity !== undefined) throw Conflict("workspace.invoice_line_billed_time", "This line's quantity comes from tracked time. Remove the line to release the time, or change the rate.");
      const set = {
        ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
        ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}),
        ...(patch.unitPrice !== undefined ? { unit_price: patch.unitPrice } : {}),
      };
      if (Object.keys(set).length) await workspaceDb().updateTable("workspace_invoice_items").set(set).where("id", "=", itemId).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.line_updated", resourceType: "workspace_invoice", resourceId: id, after: { itemId, ...set } });
    });
    return this.get(id);
  }

  /** Remove a line; tracked time it billed is released (it can be billed again). */
  async removeItem(id: string, itemId: string, p: Principal) {
    await this.uow.transaction(async () => {
      await this.requireDraft(id);
      const db = workspaceDb();
      await db.updateTable("workspace_time_entries").set({ invoice_id: null, invoice_item_id: null }).where("invoice_item_id", "=", itemId).execute();
      const r = await db.deleteFrom("workspace_invoice_items").where("id", "=", itemId).where("invoice_id", "=", id).executeTakeFirst();
      if (!Number(r.numDeletedRows)) throw NotFound("workspace.invoice_line_not_found", "Line not found on this invoice.");
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.line_removed", resourceType: "workspace_invoice", resourceId: id, after: { itemId } });
    });
    return this.get(id);
  }

  /** Unbilled, finished, billable time of this invoice's company (optionally one project / a date range). */
  async billableTime(id: string, filter: { projectId?: string; from?: string; to?: string }) {
    return readInTenant(async () => {
      const inv = await this.require(id);
      let q = workspaceDb()
        .selectFrom("workspace_time_entries as e")
        .innerJoin("workspace_projects as pr", "pr.id", "e.project_id")
        .leftJoin("workspace_tasks as t", "t.id", "e.task_id")
        .select(["e.id", "e.project_id", "e.task_id", "e.user_id", "e.work_date", "e.minutes", "e.note", "pr.name as project_name", "t.title as task_title"])
        .where("e.organization_id", "=", inv.organization_id)
        .where("e.invoice_id", "is", null)
        .where("e.billable", "=", true)
        .where("e.minutes", ">", 0)
        .where((eb) => eb.or([eb("e.ended_at", "is not", null), eb("e.started_at", "is", null)]));
      const projectId = filter.projectId ?? inv.project_id ?? undefined;
      if (projectId) q = q.where("e.project_id", "=", projectId);
      if (filter.from) q = q.where("e.work_date", ">=", filter.from as never);
      if (filter.to) q = q.where("e.work_date", "<=", filter.to as never);
      const rows = await q.orderBy("e.work_date").execute();
      const names = await namesFor(rows.map((r) => r.user_id));
      return rows.map((r) => ({ id: r.id, projectId: r.project_id, projectName: r.project_name, taskId: r.task_id, taskTitle: r.task_title, userName: names.get(r.user_id)?.name ?? "Team member", workDate: iso(r.work_date), minutes: r.minutes, note: r.note }));
    });
  }

  /** Bill tracked time: one line per task (or per project for time with no task), hours x rate; the time is frozen. */
  async billTime(id: string, input: { entryIds: string[]; hourlyRate: number }, p: Principal) {
    if (!input.entryIds.length) throw ValidationError("workspace.no_time_selected", "Choose the time to bill.");
    await this.uow.transaction(async () => {
      const inv = await this.requireDraft(id);
      const db = workspaceDb();
      const rows = await db
        .selectFrom("workspace_time_entries as e")
        .innerJoin("workspace_projects as pr", "pr.id", "e.project_id")
        .leftJoin("workspace_tasks as t", "t.id", "e.task_id")
        .select(["e.id", "e.project_id", "e.task_id", "e.minutes", "e.organization_id", "e.invoice_id", "e.billable", "e.ended_at", "e.started_at", "pr.name as project_name", "t.title as task_title"])
        .where("e.id", "in", input.entryIds)
        .execute();
      if (rows.length !== new Set(input.entryIds).size) throw NotFound("workspace.time_not_found", "Some of that time no longer exists.");
      for (const r of rows) {
        if (r.organization_id !== inv.organization_id) throw ValidationError("workspace.time_other_company", "Some of that time belongs to another company.");
        if (r.invoice_id) throw Conflict("workspace.time_invoiced", "Some of that time is already on an invoice.");
        if (!r.billable || r.minutes < 1 || (r.started_at && !r.ended_at)) throw ValidationError("workspace.time_not_billable", "Only finished, billable time can be billed.");
      }
      const groups = new Map<string, { label: string; ids: string[]; minutes: number }>();
      for (const r of rows) {
        const key = r.task_id ?? `project:${r.project_id}`;
        const g = groups.get(key) ?? { label: r.task_title ? `${r.task_title} (${r.project_name})` : `${r.project_name}: time`, ids: [], minutes: 0 };
        g.ids.push(r.id);
        g.minutes += r.minutes;
        groups.set(key, g);
      }
      let position = await this.nextPosition(id);
      for (const g of groups.values()) {
        const itemId = workspaceId("wii");
        await db.insertInto("workspace_invoice_items").values({ id: itemId, organization_id: inv.organization_id, invoice_id: id, position: position++, description: g.label, quantity: Math.round((g.minutes / 60) * 100) / 100, unit_price: input.hourlyRate }).execute();
        await db.updateTable("workspace_time_entries").set({ invoice_id: id, invoice_item_id: itemId }).where("id", "in", g.ids).execute();
      }
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.time_billed", resourceType: "workspace_invoice", resourceId: id, after: { entries: rows.length, hourlyRate: input.hourlyRate } });
    });
    return this.get(id);
  }

  /** Send: gives the next number (AUR-YYYY-NNNN) and tells the company's people. */
  async send(id: string, p: Principal) {
    const inv = await this.uow.transaction(async () => {
      const draft = await this.requireDraft(id);
      const items = await workspaceDb().selectFrom("workspace_invoice_items").select("id").where("invoice_id", "=", id).executeTakeFirst();
      if (!items) throw ValidationError("workspace.invoice_empty", "Add at least one line before sending.");
      const year = iso(draft.issue_date)!.slice(0, 4);
      // One numbering at a time across the whole workspace.
      await sql`select pg_advisory_xact_lock(hashtext('workspace_invoice_number'))`.execute(workspaceDb());
      const last = await sql<{ n: number | null }>`select max(substring(number from '^AUR-\\d{4}-(\\d+)$')::int) as n from workspace_invoices where number like ${`AUR-${year}-%`}`.execute(systemDb());
      const number = `AUR-${year}-${String((last.rows[0]?.n ?? 0) + 1).padStart(4, "0")}`;
      const after = await workspaceDb().updateTable("workspace_invoices").set({ status: "sent", number, sent_at: new Date() }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.sent", resourceType: "workspace_invoice", resourceId: id, after: { number } });
      return after;
    });
    const to = await clientUsersOf(inv.organization_id);
    await this.notifier.notify(to, { type: "workspace.invoice.sent", title: `Invoice ${inv.number}`, body: `A new invoice of ${num(inv.total).toFixed(2)} ${inv.currency} is ready.`, link: `#/invoices/${id}` }, p.userId);
    return this.get(id);
  }

  async markPaid(id: string, p: Principal) {
    await this.uow.transaction(async () => {
      const inv = await this.require(id);
      if (inv.status !== "sent") throw Conflict("workspace.invoice_not_sent", "Only a sent invoice can be marked paid.");
      await workspaceDb().updateTable("workspace_invoices").set({ status: "paid", paid_at: new Date() }).where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.paid", resourceType: "workspace_invoice", resourceId: id });
    });
    return this.get(id);
  }

  /** Void: the invoice stays on record; the time it billed is released (the database does that). */
  async void(id: string, p: Principal) {
    await this.uow.transaction(async () => {
      const inv = await this.require(id);
      if (inv.status === "paid") throw Conflict("workspace.invoice_paid", "A paid invoice can't be voided.");
      if (inv.status === "void") return;
      await workspaceDb().updateTable("workspace_invoices").set({ status: "void", voided_at: new Date() }).where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.voided", resourceType: "workspace_invoice", resourceId: id });
    });
    return this.get(id);
  }

  /** Delete a draft that was never sent (its time is released). */
  async removeDraft(id: string, p: Principal) {
    await this.uow.transaction(async () => {
      await this.requireDraft(id);
      const db = workspaceDb();
      await db.updateTable("workspace_time_entries").set({ invoice_id: null, invoice_item_id: null }).where("invoice_id", "=", id).execute();
      await db.deleteFrom("workspace_invoice_items").where("invoice_id", "=", id).execute();
      await db.deleteFrom("workspace_invoices").where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.invoice.deleted", resourceType: "workspace_invoice", resourceId: id });
    });
  }

  /** Display details of companies whose invoices the caller already reached (company rows are AURIC's). */
  private async companies(ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map<string, { name: string; contactEmail: string; website: string }>();
    const r = await sql<{ id: string; name: string; contact_email: string; website: string }>`select id, name, contact_email, website from workspace_companies where id = any(${unique})`.execute(systemDb());
    return new Map(r.rows.map((c) => [c.id, { name: c.name, contactEmail: c.contact_email, website: c.website }]));
  }

  private async require(id: string) {
    const inv = await workspaceDb().selectFrom("workspace_invoices").selectAll().where("id", "=", id).executeTakeFirst();
    if (!inv) throw NotFound("workspace.invoice_not_found", "Invoice not found.");
    return inv;
  }
  private async requireDraft(id: string) {
    const inv = await this.require(id);
    if (inv.status !== "draft") throw Conflict("workspace.invoice_not_draft", "Only a draft invoice can be changed. Void it and make a new one.");
    return inv;
  }
  private async nextPosition(id: string) {
    const r = await workspaceDb().selectFrom("workspace_invoice_items").select(sql<number>`coalesce(max(position), -1) + 1`.as("n")).where("invoice_id", "=", id).executeTakeFirst();
    return Number(r?.n ?? 0);
  }
  private async billedOn(itemId: string) {
    return !!(await workspaceDb().selectFrom("workspace_time_entries").select("id").where("invoice_item_id", "=", itemId).executeTakeFirst());
  }
  private summaryView(r: { id: string; company_id: string; project_id: string | null; number: string | null; status: string; currency: string; issue_date: unknown; due_date: unknown; subtotal: string; tax_amount: string; total: string; sent_at: unknown; paid_at: unknown; created_at: unknown; company_name: string; project_name: string | null }) {
    const today = iso(new Date())!;
    const due = iso(r.due_date)!;
    return {
      ...(camel({ id: r.id, company_id: r.company_id, project_id: r.project_id, number: r.number, status: r.status, currency: r.currency, sent_at: r.sent_at, paid_at: r.paid_at, created_at: r.created_at, company_name: r.company_name, project_name: r.project_name }) as Record<string, unknown>),
      issueDate: iso(r.issue_date),
      dueDate: due,
      subtotal: num(r.subtotal),
      taxAmount: num(r.tax_amount),
      total: num(r.total),
      overdue: r.status === "sent" && due < today,
    } as { id: string; companyId: string; projectId: string | null; number: string | null; status: "draft" | "sent" | "paid" | "void"; currency: string; issueDate: string; dueDate: string; subtotal: number; taxAmount: number; total: number; overdue: boolean; companyName: string; projectName: string | null; sentAt: string | null; paidAt: string | null; createdAt: string };
  }
}
