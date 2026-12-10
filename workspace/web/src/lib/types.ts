/* Shapes the Workspace API returns (only what the screens read). */

export type ProjectStatus = 'planning' | 'in_progress' | 'on_hold' | 'completed' | 'archived';
export type Role = 'admin' | 'manager' | 'team' | 'client';

export type Ctx = { organizationId: string; organizationName: string; role: Role; kind: 'internal' | 'client'; isStaff: boolean };

export type TeamMember = { userId: string; name: string; responsibility: string; email?: string; projectRole?: 'manager' | 'member' };

export type ProjectSummary = {
  id: string;
  name: string;
  kind: string;
  description: string;
  overview: string;
  status: ProjectStatus;
  progressPct: number;
  startOn: string | null;
  dueOn: string | null;
  missionNo: number | null;
  companyName: string | null;
  manager?: { userId: string; name: string } | null;
  team: TeamMember[];
  milestones: { total: number; done: number; next: { title: string; dueOn: string } | null };
};

export type Milestone = { id: string; title: string; dueOn: string; completedAt: string | null };
export type Update = { id: string; title: string; body: string; createdAt: string; authorName: string; visibleToClient: boolean };

export type ProjectDetail = Omit<ProjectSummary, 'milestones'> & { milestones: Milestone[]; updates: Update[]; canManage?: boolean };

export type Person = { userId: string; name: string; email: string; status: 'active' | 'pending' | 'disabled'; role: string | null; inviteExpiresAt: string | null; managedProjects?: { id: string; name: string }[] };

export type Company = {
  id: string;
  clientOrganizationId: string;
  name: string;
  status: 'active' | 'paused' | 'archived';
  website: string;
  contactEmail: string;
  phone: string;
  notes: string;
  createdAt: string;
  projects?: number;
  activeProjects?: number;
  averageProgress?: number | null;
  users?: number;
};

export type CompanyDetail = Company & {
  users: Person[];
  projects: { id: string; name: string; status: ProjectStatus; progressPct: number; dueOn: string | null; missionNo: number | null }[];
};

export type Invite = { token: string; expiresAt: string; link?: string; emailSent?: boolean };

export const STATUS_LABEL: Record<ProjectStatus, string> = { planning: 'Planning', in_progress: 'In progress', on_hold: 'On hold', completed: 'Completed', archived: 'Archived' };

/** The link a person opens to activate their account. */
export const inviteLink = (token: string) => `${window.location.origin}${window.location.pathname}#/invite/${token}`;

// ── v3: tasks, files, deliverables, requests, notifications, invitations ────

export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'revision_needed' | 'completed';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { todo: 'To do', in_progress: 'In progress', in_review: 'In review', revision_needed: 'Revision needed', completed: 'Completed' };
export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

export type TaskSummary = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  assigneeId: string | null;
  assigneeName: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  dueOn: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};
export type TaskComment = { id: string; kind: 'comment' | 'submission' | 'approval' | 'revision_request'; body: string; authorId: string; authorName: string; createdAt: string };
export type FileItem = {
  id: string;
  projectId: string | null;
  projectName?: string | null;
  taskId?: string | null;
  requestId?: string | null;
  milestoneId?: string | null;
  name: string;
  contentType: string;
  byteSize: number;
  description?: string;
  visibility: 'internal' | 'client' | 'deliverable';
  uploadedBy?: string;
  uploadedByName: string;
  createdAt: string;
  /** The server says whether the signed-in person may edit this file. */
  canEdit?: boolean;
};
export type TaskDetail = TaskSummary & {
  description: string;
  createdByName: string;
  canReview: boolean;
  isAssignee: boolean;
  comments: TaskComment[];
  files: FileItem[];
};

export type DeliverableState = 'draft' | 'awaiting_feedback' | 'approved' | 'changes_requested';
export const DELIVERABLE_STATE_LABEL: Record<DeliverableState, string> = { draft: 'Draft', awaiting_feedback: 'Awaiting feedback', approved: 'Approved', changes_requested: 'Changes requested' };
export type DeliverableSummary = { id: string; projectId: string; projectName: string; title: string; description: string; currentVersion: number; publishedAt: string | null; updatedAt: string; state: DeliverableState };
export type DeliverableVersion = { id: string; versionNo: number; fileId: string | null; fileName: string | null; byteSize: number | null; linkUrl: string; note: string; createdByName: string; createdAt: string };
export type DeliverableFeedback = { id: string; versionNo: number; decision: 'comment' | 'approved' | 'changes_requested'; body: string; authorName: string; createdAt: string };
export type DeliverableDetail = DeliverableSummary & { canManage: boolean; publishedByName: string | null; versions: DeliverableVersion[]; feedback: DeliverableFeedback[] };

export type RequestKind = 'new_service' | 'project' | 'revision';
export type RequestStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'converted';
export const REQUEST_KIND_LABEL: Record<RequestKind, string> = { new_service: 'New service', project: 'Project request', revision: 'Revision' };
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { submitted: 'Submitted', under_review: 'Under review', approved: 'Approved', rejected: 'Declined', converted: 'Converted to task' };
export type RequestItem = {
  id: string;
  projectId: string | null;
  projectName: string | null;
  deliverableId: string | null;
  kind: RequestKind;
  title: string;
  body: string;
  status: RequestStatus;
  createdByName: string;
  reviewedByName: string | null;
  reviewNote: string;
  taskId: string | null;
  createdAt: string;
  files?: Attachment[];
};

/** A file attached to a request or a milestone. */
export type Attachment = { id: string; name: string; contentType: string; byteSize: number; createdAt: string; visibility?: 'internal' | 'client' | 'deliverable'; canEdit?: boolean };

export type Notice = { id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string; data?: { link?: string } | null };

export type InvitationRow = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: 'workspace_admin' | 'project_manager' | 'team_member' | 'client_user';
  organizationName: string | null;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  expiresAt: string;
  acceptedAt: string | null;
  emailSent: boolean;
  projectIds: string[];
  createdAt: string;
};

export const ROLE_LABEL: Record<string, string> = { workspace_admin: 'Admin', project_manager: 'Project manager', team_member: 'Team member', client_user: 'Client' };

export type InternalDashboard = {
  kind: 'internal';
  projects: { id: string; name: string; status: ProjectStatus; progressPct: number; dueOn: string | null; managing?: boolean }[];
  myTasks: { id: string; title: string; status: TaskStatus; priority: TaskPriority; dueOn: string | null; projectId: string; projectName: string }[];
  awaitingReview: { id: string; title: string; dueOn: string | null; projectId: string; projectName: string; assigneeName: string | null }[];
  openRequests: { id: string; title: string; status: RequestStatus; kind: RequestKind; projectId: string | null; createdAt: string }[];
};
export type ClientDashboard = {
  kind: 'client';
  projects: { id: string; name: string; status: ProjectStatus; progressPct: number; dueOn: string | null }[];
  latestDeliverables: { id: string; title: string; projectId: string; projectName: string; publishedAt: string | null }[];
  pendingFeedback: { id: string; title: string; projectName: string }[];
  openRequests: { id: string; title: string; status: RequestStatus; kind: RequestKind; createdAt: string }[];
  recentUpdates: { id: string; title: string; body: string; publishedAt: string; projectId: string; projectName: string }[];
  upcomingMilestones: { id: string; title: string; dueOn: string; projectId: string }[];
};

export const fileSize = (n: number | null | undefined) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
