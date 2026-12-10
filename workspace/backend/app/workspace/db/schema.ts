import type { Json } from "../../../../../core/kernel/db/json.js";
import type { ColumnType } from "kysely";
export type Generated<T> =
  T extends ColumnType<infer S, infer I, infer U>
    ? ColumnType<S, I | undefined, U>
    : ColumnType<T, T | undefined, T>;
export type Timestamp = ColumnType<Date, Date | string, Date | string>;

export type workspace_companies = {
  id: string;
  /**
   * The AURIC organization id (tenant of this row).
   */
  organization_id: string;
  /**
   * The company's own Core organization (holds its users and projects).
   */
  client_organization_id: string;
  name: string;
  /**
   * @kyselyType('active' | 'paused' | 'archived')
   */
  status: Generated<"active" | "paused" | "archived">;
  website: Generated<string>;
  contact_email: Generated<string>;
  phone: Generated<string>;
  /**
   * Private to AURIC.
   */
  notes: Generated<string>;
  account_manager_id: string | null;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_invitations = {
  id: string;
  organization_id: string;
  user_id: string;
  /**
   * The organization the person joins: AURIC for staff, the company's org for client users.
   */
  target_organization_id: string;
  /**
   * @kyselyType('workspace_admin' | 'project_manager' | 'team_member' | 'client_user')
   */
  role_key: "workspace_admin" | "project_manager" | "team_member" | "client_user";
  email: string;
  /**
   * SHA-256 of the token in the link; the token itself is never stored.
   */
  token_hash: string;
  expires_at: Timestamp;
  accepted_at: Timestamp | null;
  revoked_at: Timestamp | null;
  /**
   * Projects a project manager is given when the invitation is accepted.
   */
  project_ids: Generated<string[]>;
  /**
   * When the invitation email was handed to the mail transport (null = not emailed; the link was shared by hand).
   */
  email_sent_at: Timestamp | null;
  created_by: string;
  created_at: Generated<Timestamp>;
};
export type workspace_milestones = {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  due_on: Timestamp;
  completed_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_project_members = {
  id: string;
  organization_id: string;
  project_id: string;
  user_id: string;
  /**
   * What this person does on the project, e.g. "Lead developer", "Video editor".
   */
  responsibility: string;
  /**
   * @kyselyType('manager' | 'member')
   */
  project_role: Generated<"manager" | "member">;
  added_by: string;
  created_at: Generated<Timestamp>;
};
export type workspace_projects = {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  /**
   * @kyselyType('video' | 'design' | 'content' | 'website' | 'app' | 'system' | 'strategy' | 'other')
   */
  kind: Generated<
    "video" | "design" | "content" | "website" | "app" | "system" | "strategy" | "other"
  >;
  description: Generated<string>;
  overview: Generated<string>;
  /**
   * @kyselyType('planning' | 'in_progress' | 'on_hold' | 'completed' | 'archived')
   */
  status: Generated<"planning" | "in_progress" | "on_hold" | "completed" | "archived">;
  /**
   * 0-100, set by an admin.
   */
  progress_pct: Generated<number>;
  start_on: Timestamp | null;
  due_on: Timestamp | null;
  /**
   * AURIC-wide mission number, assigned by a trigger on insert.
   */
  mission_no: number | null;
  /**
   * Optional project lead (an AURIC staff user).
   */
  lead_user_id: string | null;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_updates = {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  body: string;
  author_id: string;
  /**
   * NULL = internal (staff only, restrictive RLS); set = visible to the client.
   */
  published_at: Timestamp | null;
  published_by: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_tasks = {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  description: Generated<string>;
  assignee_id: string | null;
  created_by: string;
  /**
   * @kyselyType('low' | 'normal' | 'high' | 'urgent')
   */
  priority: Generated<"low" | "normal" | "high" | "urgent">;
  /**
   * @kyselyType('todo' | 'in_progress' | 'in_review' | 'revision_needed' | 'completed')
   */
  status: Generated<"todo" | "in_progress" | "in_review" | "revision_needed" | "completed">;
  due_on: Timestamp | null;
  submitted_at: Timestamp | null;
  completed_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_task_comments = {
  id: string;
  organization_id: string;
  project_id: string;
  task_id: string;
  author_id: string;
  /**
   * @kyselyType('comment' | 'submission' | 'approval' | 'revision_request')
   */
  kind: Generated<"comment" | "submission" | "approval" | "revision_request">;
  body: Generated<string>;
  file_id: string | null;
  created_at: Generated<Timestamp>;
};
export type workspace_files = {
  id: string;
  organization_id: string;
  /**
   * Null only for an attachment on a request that has no project yet.
   */
  project_id: string | null;
  task_id: string | null;
  /**
   * An attachment on a client request.
   */
  request_id: string | null;
  /**
   * A file attached to a milestone.
   */
  milestone_id: string | null;
  /**
   * The Core `files` row holding the bytes (kept in the AURIC organization).
   */
  core_file_id: string;
  name: string;
  content_type: string;
  byte_size: string | number | bigint;
  description: Generated<string>;
  /**
   * @kyselyType('internal' | 'client' | 'deliverable')
   */
  visibility: Generated<"internal" | "client" | "deliverable">;
  uploaded_by: string;
  created_at: Generated<Timestamp>;
};
export type workspace_deliverables = {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  description: Generated<string>;
  current_version: Generated<number>;
  created_by: string;
  published_at: Timestamp | null;
  published_by: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_deliverable_versions = {
  id: string;
  organization_id: string;
  project_id: string;
  deliverable_id: string;
  version_no: number;
  file_id: string | null;
  link_url: Generated<string>;
  note: Generated<string>;
  created_by: string;
  created_at: Generated<Timestamp>;
};
export type workspace_deliverable_feedback = {
  id: string;
  organization_id: string;
  project_id: string;
  deliverable_id: string;
  version_no: number;
  author_id: string;
  /**
   * @kyselyType('comment' | 'approved' | 'changes_requested')
   */
  decision: Generated<"comment" | "approved" | "changes_requested">;
  body: Generated<string>;
  created_at: Generated<Timestamp>;
};
export type workspace_requests = {
  id: string;
  organization_id: string;
  project_id: string | null;
  deliverable_id: string | null;
  /**
   * @kyselyType('new_service' | 'project' | 'revision')
   */
  kind: "new_service" | "project" | "revision";
  title: string;
  body: Generated<string>;
  /**
   * @kyselyType('submitted' | 'under_review' | 'approved' | 'rejected' | 'converted')
   */
  status: Generated<"submitted" | "under_review" | "approved" | "rejected" | "converted">;
  created_by: string;
  reviewed_by: string | null;
  review_note: Generated<string>;
  task_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
/** Money and quantities come back from Postgres NUMERIC as strings; send numbers or strings. */
type Numeric = ColumnType<string, number | string, number | string>;

export type workspace_invoices = {
  id: string;
  organization_id: string;
  company_id: string;
  project_id: string | null;
  number: string | null;
  status: Generated<"draft" | "sent" | "paid" | "void">;
  currency: Generated<string>;
  issue_date: Generated<Timestamp>;
  due_date: Generated<Timestamp>;
  tax_rate: ColumnType<string, number | string | undefined, number | string>;
  subtotal: ColumnType<string, never, never>;
  tax_amount: ColumnType<string, never, never>;
  total: ColumnType<string, never, never>;
  notes: Generated<string>;
  created_by: string;
  sent_at: Timestamp | null;
  paid_at: Timestamp | null;
  voided_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};

export type workspace_invoice_items = {
  id: string;
  organization_id: string;
  invoice_id: string;
  position: Generated<number>;
  description: string;
  quantity: Numeric;
  unit_price: Numeric;
  amount: ColumnType<string, never, never>;
  created_at: Generated<Timestamp>;
};

export type workspace_time_entries = {
  id: string;
  organization_id: string;
  project_id: string;
  task_id: string | null;
  user_id: string;
  work_date: Generated<Timestamp>;
  minutes: Generated<number>;
  started_at: Timestamp | null;
  ended_at: Timestamp | null;
  note: Generated<string>;
  billable: Generated<boolean>;
  invoice_id: string | null;
  invoice_item_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type WorkspaceTables = {
  workspace_companies: workspace_companies;
  workspace_deliverable_feedback: workspace_deliverable_feedback;
  workspace_deliverable_versions: workspace_deliverable_versions;
  workspace_deliverables: workspace_deliverables;
  workspace_files: workspace_files;
  workspace_invoices: workspace_invoices;
  workspace_invoice_items: workspace_invoice_items;
  workspace_time_entries: workspace_time_entries;
  workspace_invitations: workspace_invitations;
  workspace_milestones: workspace_milestones;
  workspace_project_members: workspace_project_members;
  workspace_projects: workspace_projects;
  workspace_requests: workspace_requests;
  workspace_task_comments: workspace_task_comments;
  workspace_tasks: workspace_tasks;
  workspace_updates: workspace_updates;
};
