import type { Json } from "../../../../../core/kernel/db/json.js";
import type { ColumnType } from "kysely";
export type Generated<T> =
  T extends ColumnType<infer S, infer I, infer U>
    ? ColumnType<S, I | undefined, U>
    : ColumnType<T, T | undefined, T>;
export type Timestamp = ColumnType<Date, Date | string, Date | string>;

export type workspace_activity = {
  id: string;
  organization_id: string;
  project_id: string;
  actor_id: string;
  /**
   * e.g. task_done | request_submitted | deliverable_approved | update_published | milestone_reached
   */
  kind: string;
  text: string;
  client_visible: Generated<boolean>;
  created_at: Generated<Timestamp>;
};
export type workspace_clients = {
  id: string;
  /**
   * The AURIC organization id (tenant of this row).
   */
  organization_id: string;
  /**
   * The client company's own organization (a separate tenant that holds its projects and users).
   */
  client_organization_id: string;
  name: string;
  /**
   * @kyselyType('active' | 'paused' | 'archived')
   */
  status: Generated<"active" | "paused" | "archived">;
  /**
   * The AURIC account manager responsible for this client.
   */
  account_manager_id: string;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_deliverable_decisions = {
  id: string;
  organization_id: string;
  deliverable_id: string;
  version: number;
  /**
   * @kyselyType('approved' | 'changes_requested')
   */
  decision: "approved" | "changes_requested";
  comment: Generated<string>;
  decided_by: string;
  /**
   * The tracked request created when changes were requested.
   */
  request_id: string | null;
  created_at: Generated<Timestamp>;
};
export type workspace_deliverable_versions = {
  id: string;
  organization_id: string;
  deliverable_id: string;
  version: number;
  /**
   * Core files.id of the uploaded asset, or an external_url for hosted video / staging builds.
   */
  file_id: string | null;
  external_url: string | null;
  note: Generated<string>;
  created_by: string;
  created_at: Generated<Timestamp>;
};
export type workspace_deliverables = {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  /**
   * @kyselyType('video' | 'design' | 'document' | 'build' | 'other')
   */
  kind: Generated<"video" | "design" | "document" | "build" | "other">;
  /**
   * Unpublished (draft) deliverables are hidden from client sessions by a restrictive RLS policy.
   * @kyselyType('draft' | 'awaiting' | 'approved' | 'changes')
   */
  status: Generated<"draft" | "awaiting" | "approved" | "changes">;
  current_version: Generated<number>;
  published_at: Timestamp | null;
  published_by: string | null;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_internal_notes = {
  id: string;
  organization_id: string;
  client_organization_id: string;
  project_id: string | null;
  /**
   * @kyselyType('client' | 'project' | 'request' | 'deliverable')
   */
  subject_type: "client" | "project" | "request" | "deliverable";
  subject_id: string;
  body: string;
  pinned: Generated<boolean>;
  author_id: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_milestones = {
  id: string;
  organization_id: string;
  project_id: string;
  phase_id: string | null;
  title: string;
  due_on: Timestamp;
  completed_at: Timestamp | null;
  /**
   * Which of the sun's twelve rays this milestone is (1-3 Dawn, 4-6 Rise, 7-9 Noon, 10-12 Radiate).
   */
  ray: number | null;
  /**
   * @kyselyType('media' | 'pr' | 'ai' | 'software' | 'design' | 'strategy' | 'content' | null)
   */
  service: "media" | "pr" | "ai" | "software" | "design" | "strategy" | "content" | null | null;
  /**
   * The deliverable whose approval lights this ray.
   */
  deliverable_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_phases = {
  id: string;
  organization_id: string;
  project_id: string;
  name: string;
  position: number;
  /**
   * @kyselyType('done' | 'active' | 'next')
   */
  status: Generated<"done" | "active" | "next">;
  starts_on: Timestamp | null;
  ends_on: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_project_directory = {
  id: string;
  organization_id: string;
  client_organization_id: string;
  client_name: string;
  project_id: string;
  project_name: string;
  /**
   * @kyselyType('on-track' | 'in-review' | 'waiting' | 'complete')
   */
  status: "on-track" | "in-review" | "waiting" | "complete";
  progress_pct: Generated<number>;
  owner_user_id: string;
  due_on: Timestamp | null;
  open_requests: Generated<number>;
  awaiting_review: Generated<number>;
  mission_no: number | null;
  rays_lit: Generated<number>;
  rays_total: Generated<number>;
  core_lit: Generated<boolean>;
  sun_complete: Generated<boolean>;
  updated_at: Generated<Timestamp>;
};
export type workspace_project_members = {
  id: string;
  organization_id: string;
  project_id: string;
  user_id: string;
  /**
   * Display label, e.g. "Account manager", "Lead editor", "Marketing Director".
   */
  member_role: string;
  /**
   * @kyselyType('staff' | 'client')
   */
  kind: "staff" | "client";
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
  summary: Generated<string>;
  /**
   * Short bullet list shown on the project overview (JSON array of strings).
   */
  objectives: Generated<unknown>;
  /**
   * @kyselyType('on-track' | 'in-review' | 'waiting' | 'complete')
   */
  status: Generated<"on-track" | "in-review" | "waiting" | "complete">;
  /**
   * Staff override of the computed (tasks-done) progress; NULL = computed.
   */
  manual_progress_pct: number | null;
  start_on: Timestamp | null;
  due_on: Timestamp | null;
  /**
   * The AURIC project owner (a staff user).
   */
  owner_user_id: string;
  /**
   * AURIC-wide mission number (MISSION 004), assigned by a trigger on insert.
   */
  mission_no: number | null;
  /**
   * The day the contract was signed: the sun's core lights from this date.
   */
  contract_signed_on: Timestamp | null;
  /**
   * Core services bought (JSON array of 'media' | 'pr' | 'ai' | 'software' | 'design' | 'strategy' | 'content'); their rays are drawn longer.
   */
  core_services: Generated<unknown>;
  created_by: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_request_attachments = {
  id: string;
  organization_id: string;
  request_id: string;
  /**
   * Core files.id (uploaded through Core's presigned-upload flow).
   */
  file_id: string;
  created_by: string;
  created_at: Generated<Timestamp>;
};
export type workspace_request_events = {
  id: string;
  organization_id: string;
  request_id: string;
  actor_id: string;
  /**
   * e.g. submitted | status_changed | assigned | scope_reviewed | approved | declined | comment
   */
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  created_at: Generated<Timestamp>;
};
export type workspace_requests = {
  id: string;
  organization_id: string;
  project_id: string;
  /**
   * @kyselyType('revision' | 'new_task' | 'extra_service' | 'support')
   */
  type: "revision" | "new_task" | "extra_service" | "support";
  title: string;
  details: Generated<string>;
  /**
   * @kyselyType('low' | 'normal' | 'high' | 'urgent')
   */
  priority: Generated<"low" | "normal" | "high" | "urgent">;
  preferred_on: Timestamp | null;
  /**
   * @kyselyType('submitted' | 'in_review' | 'awaiting_client' | 'in_progress' | 'done' | 'declined' | 'cancelled')
   */
  status: Generated<
    | "submitted"
    | "in_review"
    | "awaiting_client"
    | "in_progress"
    | "done"
    | "declined"
    | "cancelled"
  >;
  /**
   * Does this change the agreed scope, budget or timeline? Set by staff on review.
   * @kyselyType('none' | 'possible' | 'confirmed')
   */
  scope_impact: Generated<"none" | "possible" | "confirmed">;
  /**
   * Out-of-scope work cannot become committed (in_progress / done) until approval_state is approved.
   * @kyselyType('not_required' | 'pending' | 'approved' | 'declined')
   */
  approval_state: Generated<"not_required" | "pending" | "approved" | "declined">;
  approval_note: string | null;
  approved_by: string | null;
  approved_at: Timestamp | null;
  /**
   * Responsible AURIC team member (assigned on review).
   */
  owner_user_id: string | null;
  requested_by: string;
  /**
   * Set when the request came from "request changes" on a deliverable.
   */
  deliverable_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type workspace_tasks = {
  id: string;
  organization_id: string;
  project_id: string;
  phase_id: string | null;
  title: string;
  owner_user_id: string | null;
  due_on: Timestamp | null;
  completed_at: Timestamp | null;
  /**
   * false = internal-only: hidden from client sessions by a restrictive RLS policy, not just by the API.
   */
  client_visible: Generated<boolean>;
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
   * NULL = draft, visible to staff only (restrictive RLS). Publishing is an explicit, attributed act.
   */
  published_at: Timestamp | null;
  published_by: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
};
export type WorkspaceTables = {
  workspace_activity: workspace_activity;
  workspace_clients: workspace_clients;
  workspace_deliverable_decisions: workspace_deliverable_decisions;
  workspace_deliverable_versions: workspace_deliverable_versions;
  workspace_deliverables: workspace_deliverables;
  workspace_internal_notes: workspace_internal_notes;
  workspace_milestones: workspace_milestones;
  workspace_phases: workspace_phases;
  workspace_project_directory: workspace_project_directory;
  workspace_project_members: workspace_project_members;
  workspace_projects: workspace_projects;
  workspace_request_attachments: workspace_request_attachments;
  workspace_request_events: workspace_request_events;
  workspace_requests: workspace_requests;
  workspace_tasks: workspace_tasks;
  workspace_updates: workspace_updates;
};
