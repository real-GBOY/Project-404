/* Shapes the Workspace API returns (only what the screens read). */

export type ProjectStatus = 'planning' | 'in_progress' | 'on_hold' | 'completed';
export type Role = 'admin' | 'team' | 'client';

export type Ctx = { organizationId: string; organizationName: string; role: Role; kind: 'internal' | 'client'; isStaff: boolean };

export type TeamMember = { userId: string; name: string; responsibility: string; email?: string };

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
  team: TeamMember[];
  milestones: { total: number; done: number; next: { title: string; dueOn: string } | null };
};

export type Milestone = { id: string; title: string; dueOn: string; completedAt: string | null };
export type Update = { id: string; title: string; body: string; createdAt: string; authorName: string; visibleToClient: boolean };

export type ProjectDetail = Omit<ProjectSummary, 'milestones'> & { milestones: Milestone[]; updates: Update[] };

export type Person = { userId: string; name: string; email: string; status: 'active' | 'pending' | 'disabled'; role: string | null; inviteExpiresAt: string | null };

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

export type Invite = { token: string; expiresAt: string };

export const STATUS_LABEL: Record<ProjectStatus, string> = { planning: 'Planning', in_progress: 'In progress', on_hold: 'On hold', completed: 'Completed' };

/** The link a person opens to activate their account. */
export const inviteLink = (token: string) => `${window.location.origin}${window.location.pathname}#/invite/${token}`;
