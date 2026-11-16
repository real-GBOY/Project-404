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
   * @kyselyType('workspace_admin' | 'team_member' | 'client_user')
   */
  role_key: "workspace_admin" | "team_member" | "client_user";
  email: string;
  /**
   * SHA-256 of the token in the link; the token itself is never stored.
   */
  token_hash: string;
  expires_at: Timestamp;
  accepted_at: Timestamp | null;
  revoked_at: Timestamp | null;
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
   * @kyselyType('planning' | 'in_progress' | 'on_hold' | 'completed')
   */
  status: Generated<"planning" | "in_progress" | "on_hold" | "completed">;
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
export type WorkspaceTables = {
  workspace_companies: workspace_companies;
  workspace_invitations: workspace_invitations;
  workspace_milestones: workspace_milestones;
  workspace_project_members: workspace_project_members;
  workspace_projects: workspace_projects;
  workspace_updates: workspace_updates;
};
