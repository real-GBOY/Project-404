/*
 * View models for the client portal, and the live registries the views read from.
 * Nothing here is sample data: `lib/load.ts` fills the registries from the Workspace API after sign-in
 * and empties them on sign-out; the store then re-renders the views.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const d0 = new Date();
export const TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

export type Member = { id: string; name: string; initials: string; role: string };
export type PhaseStatus = 'done' | 'active' | 'next';
export type Phase = { name: string; status: PhaseStatus; from: string; to: string };
export type Task = { title: string; owner: string; phase: string; done: boolean; due: string };
export type Milestone = { title: string; date: string; done: boolean };
export type Revision = { date: string; who: string; change: string };

export type ProjectStatus = 'on-track' | 'in-review' | 'waiting' | 'complete';

export type Project = {
  id: string;
  name: string;
  category: string;
  status: ProjectStatus;
  progress: number;
  start: string;
  due: string;
  milestone: string;
  team: { id: string; responsibility: string }[];
  summary: string;
  objectives: string[];
  phases: Phase[];
  tasks: Task[];
  milestones: Milestone[];
  revisions: Revision[];
};

export type DeliverableStatus = 'awaiting' | 'approved' | 'changes';
export type Version = { v: number; date: string; by: string; note: string; url?: string };
export type Deliverable = {
  id: string;
  projectId: string;
  title: string;
  kind: 'Video' | 'Design' | 'Document' | 'Build';
  status: DeliverableStatus;
  versions: Version[];
  decisions: { v: number; decision: 'approved' | 'changes_requested'; by: string; at: string; comment: string }[];
};

export type RequestStatus = 'submitted' | 'in-review' | 'in-progress' | 'awaiting-you' | 'done' | 'declined' | 'cancelled';
export type Approval = 'not_required' | 'pending' | 'approved' | 'declined';
export type RequestType = 'Revision' | 'New task' | 'Extra service' | 'Support';
export type ClientRequest = {
  id: string;
  projectId: string;
  title: string;
  type: RequestType;
  detail: string;
  priority: 'Normal' | 'High';
  /** Short human reference shown instead of the internal id. */
  ref: string;
  /** Submitted by the signed-in person. */
  mine: boolean;
  status: RequestStatus;
  approval: Approval;
  approvalNote?: string;
  created: string;
  preferred?: string;
  owner?: string;
  files: string[];
  log: { date: string; text: string }[];
};

export type Message = { from: string; at: string; text: string };
export type Thread = { id: string; projectId: string | null; title: string; messages: Message[] };

export type Activity = { at: string; who: string; text: string; projectId: string };
export type Notice = { id: string; at: string; text: string; href: string; read: boolean };


/** The signed-in client contact. Filled by `load.ts`. */
export const CLIENT = {
  company: '',
  user: { id: '', name: '', initials: '', role: '' } as Member,
};

const UNKNOWN: Member = { id: '', name: 'AURIC team', initials: 'A', role: 'AURIC' };

/** People seen so far (project team, authors, deciders). Unknown ids resolve to the AURIC team, never crash. */
export const PEOPLE: Record<string, Member> = new Proxy({} as Record<string, Member>, {
  get: (t, k: string) => t[k] ?? UNKNOWN,
  has: (t, k: string) => k in t,
});
export const knownPerson = (id: string) => Object.prototype.hasOwnProperty.call(PEOPLE, id);

export const PROJECTS: Project[] = [];
export const DELIVERABLES: Deliverable[] = [];
export const REQUESTS: ClientRequest[] = [];
export const ACTIVITY: Activity[] = [];

export function resetRegistries() {
  PROJECTS.length = 0;
  DELIVERABLES.length = 0;
  REQUESTS.length = 0;
  ACTIVITY.length = 0;
  PERMISSIONS.clear();
  for (const k of Object.keys(PEOPLE)) delete (PEOPLE as Record<string, Member>)[k];
}

/** Permission keys of the signed-in person in this workspace (from the API). The server enforces them; the UI mirrors them. */
export const PERMISSIONS = new Set<string>();
export const can = (key: string) => PERMISSIONS.has(key) || PERMISSIONS.has('*:*');
