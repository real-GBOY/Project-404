import { api, readSession } from './api';
import {
  ACTIVITY,
  CLIENT,
  DELIVERABLES,
  PERMISSIONS,
  PEOPLE,
  PROJECTS,
  REQUESTS,
  resetRegistries,
  type Activity,
  type ClientRequest,
  type Deliverable,
  type Member,
  type Notice,
  type Project,
  type RequestStatus,
  type RequestType,
} from './data';

/* Raw API shapes (only the fields the portal reads). */
type ApiProject = {
  id: string; name: string; kind: string; summary: string; objectives: string[] | string; status: Project['status'];
  startOn: string | null; dueOn: string | null; progressPct: number;
};
type ApiProjectDetail = ApiProject & {
  phases: { id: string; name: string; status: 'done' | 'active' | 'next'; startsOn: string | null; endsOn: string | null }[];
  milestones: { title: string; dueOn: string; completedAt: string | null }[];
  tasks: { title: string; phaseId: string | null; ownerUserId: string | null; dueOn: string | null; completedAt: string | null }[];
  team: { userId: string; memberRole: string; kind: 'staff' | 'client'; displayName: string }[];
};
type ApiActivity = { actorId: string; kind: string; text: string; createdAt: string; projectId: string };
type ApiDeliverable = {
  id: string; projectId: string; title: string; kind: string; status: Deliverable['status'];
  versions: { version: number; externalUrl: string | null; note: string; createdBy: string; createdAt: string }[];
  decisions: { version: number; decision: 'approved' | 'changes_requested'; comment: string; decidedBy: string; createdAt: string }[];
};
type ApiRequest = {
  id: string; projectId: string; type: string; title: string; details: string; priority: string; preferredOn: string | null;
  requestedBy: string; status: string; approvalState: ClientRequest['approval']; approvalNote: string | null; ownerUserId: string | null; createdAt: string;
  events?: { eventType: string; note: string | null; toStatus: string | null; createdAt: string }[];
};

const KIND: Record<string, string> = {
  video: 'Video', design: 'Design', content: 'Content', website: 'Website', app: 'App', system: 'System', strategy: 'Strategy', other: 'Project',
};
const DELIVERABLE_KIND: Record<string, Deliverable['kind']> = { video: 'Video', design: 'Design', document: 'Document', build: 'Build', other: 'Document' };
const REQUEST_TYPE: Record<string, RequestType> = { revision: 'Revision', new_task: 'New task', extra_service: 'Extra service', support: 'Support' };
const REQUEST_STATUS: Record<string, RequestStatus> = {
  submitted: 'submitted', in_review: 'in-review', awaiting_client: 'awaiting-you', in_progress: 'in-progress',
  done: 'done', declined: 'declined', cancelled: 'cancelled',
};

const pad = (n: number) => String(n).padStart(2, '0');
/** Local wall-clock "YYYY-MM-DDTHH:mm" from an ISO instant, so times read in the viewer's timezone. */
const local = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const date = (v: string | null | undefined, fallback = '') => (v ? v.slice(0, 10) : fallback);
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

export function addPerson(id: string, name: string, role: string) {
  const m: Member = { id, name, initials: initials(name), role };
  (PEOPLE as Record<string, Member>)[id] = m;
}

const SEEN_KEY = (userId: string) => `auric-workspace-seen-${userId}`;
export const markNoticesSeen = (userId: string) => {
  try { localStorage.setItem(SEEN_KEY(userId), new Date().toISOString()); } catch { /* not persisted */ }
};
const seenAt = (userId: string): string => {
  try { return localStorage.getItem(SEEN_KEY(userId)) ?? ''; } catch { return ''; }
};

function noticeHref(a: ApiActivity): string {
  if (a.kind.startsWith('request')) return '#/requests';
  if (a.kind.startsWith('deliverable')) return '#/deliverables';
  return `#/projects/${a.projectId}`;
}

/** Fetch everything the signed-in client may see and hydrate the registries the views read from. */
export async function loadWorkspace(): Promise<{ notices: Notice[] }> {
  const s = readSession();
  if (!s) throw new Error('Not signed in');

  const [me, projectList, deliverableList, requestList] = await Promise.all([
    api<{ permissions: string[] }>('/me'),
    api<ApiProject[]>('/workspace/projects'),
    api<{ id: string }[]>('/workspace/deliverables'),
    api<{ id: string }[]>('/workspace/requests'),
  ]);
  const [details, activities, deliverables, requests] = await Promise.all([
    Promise.all(projectList.map((p) => api<ApiProjectDetail>(`/workspace/projects/${p.id}`))),
    Promise.all(projectList.map((p) => api<ApiActivity[]>(`/workspace/projects/${p.id}/activity`))),
    Promise.all(deliverableList.map((d) => api<ApiDeliverable>(`/workspace/deliverables/${d.id}`))),
    Promise.all(requestList.map((r) => api<ApiRequest>(`/workspace/requests/${r.id}`))),
  ]);

  // Everything below is synchronous, so concurrent loads cannot interleave and double up the registries.
  resetRegistries();
  me.permissions.forEach((p) => PERMISSIONS.add(p));
  const name = s.user.displayName ?? s.user.email;
  CLIENT.company = s.organizationName ?? '';
  CLIENT.user = { id: s.user.id, name, initials: initials(name), role: s.organizationName ?? '' };
  addPerson(s.user.id, name, s.organizationName ?? 'You');
  for (const d of details) for (const t of d.team) if (t.userId !== s.user.id) addPerson(t.userId, t.displayName, t.memberRole);

  details.forEach((d, i) => {
    const phaseName = new Map(d.phases.map((p) => [p.id, p.name]));
    const next = d.milestones.filter((m) => !m.completedAt).sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
    PROJECTS.push({
      id: d.id,
      name: d.name,
      category: KIND[d.kind] ?? 'Project',
      status: d.status,
      progress: d.progressPct,
      start: date(d.startOn),
      due: date(d.dueOn),
      milestone: next?.title ?? '',
      team: d.team.map((t) => ({ id: t.userId, responsibility: t.memberRole })),
      summary: d.summary,
      objectives: Array.isArray(d.objectives) ? d.objectives : JSON.parse(d.objectives || '[]'),
      phases: d.phases.map((p) => ({ name: p.name, status: p.status, from: date(p.startsOn, date(d.startOn)), to: date(p.endsOn, date(d.dueOn)) })),
      tasks: d.tasks.map((t) => ({
        title: t.title, owner: t.ownerUserId ?? '', phase: (t.phaseId && phaseName.get(t.phaseId)) || '', done: Boolean(t.completedAt), due: date(t.dueOn),
      })),
      milestones: d.milestones.map((m) => ({ title: m.title, date: date(m.dueOn), done: Boolean(m.completedAt) })),
      revisions: activities[i]!.slice(0, 20).map((a) => ({ date: local(a.createdAt), who: a.actorId, change: a.text })),
    });
  });

  for (const d of deliverables) {
    DELIVERABLES.push({
      id: d.id,
      projectId: d.projectId,
      title: d.title,
      kind: DELIVERABLE_KIND[d.kind] ?? 'Document',
      status: d.status,
      versions: [...d.versions]
        .sort((a, b) => b.version - a.version)
        .map((v) => ({ v: v.version, date: local(v.createdAt), by: v.createdBy, note: v.note, ...(v.externalUrl ? { url: v.externalUrl } : {}) })),
      decisions: d.decisions.map((x) => ({ v: x.version, decision: x.decision, by: x.decidedBy, at: local(x.createdAt), comment: x.comment })),
    });
  }

  for (const r of requests) {
    REQUESTS.push({
      id: r.id,
      ref: `R-${r.id.slice(-5).toUpperCase()}`,
      mine: r.requestedBy === s.user.id,
      projectId: r.projectId,
      title: r.title,
      type: REQUEST_TYPE[r.type] ?? 'Support',
      detail: r.details,
      priority: r.priority === 'high' || r.priority === 'urgent' ? 'High' : 'Normal',
      status: REQUEST_STATUS[r.status] ?? 'submitted',
      approval: r.approvalState,
      ...(r.approvalNote ? { approvalNote: r.approvalNote } : {}),
      created: date(r.createdAt),
      ...(r.preferredOn ? { preferred: date(r.preferredOn) } : {}),
      ...(r.ownerUserId ? { owner: r.ownerUserId } : {}),
      files: [],
      log: (r.events ?? []).map((e) => ({ date: date(e.createdAt), text: eventText(e) })),
    });
  }
  REQUESTS.sort((a, b) => b.created.localeCompare(a.created));

  const all: (Activity & { _raw: ApiActivity })[] = details
    .flatMap((_, i) => activities[i]!.map((a) => ({ at: local(a.createdAt), who: a.actorId, text: a.text, projectId: a.projectId, _raw: a })))
    .sort((a, b) => b.at.localeCompare(a.at));
  ACTIVITY.push(...all.map(({ at, who, text, projectId }) => ({ at, who, text, projectId })));

  const seen = seenAt(s.user.id);
  const notices: Notice[] = all
    .filter((a) => a.who !== s.user.id)
    .slice(0, 15)
    .map((a, i) => ({ id: `${a._raw.kind}-${i}-${a.at}`, at: a.at, text: a.text, href: noticeHref(a._raw), read: Boolean(seen) && a._raw.createdAt <= seen }));
  return { notices };
}

function eventText(e: { eventType: string; note: string | null; toStatus: string | null }): string {
  const note = e.note ? `: ${e.note}` : '';
  switch (e.eventType) {
    case 'submitted': return 'Request submitted';
    case 'triaged': return `Reviewed by AURIC${note}`;
    case 'approved': return `Approved by AURIC${note}`;
    case 'declined': return `Declined by AURIC${note}`;
    case 'assigned': return 'An owner was assigned';
    case 'cancelled': return 'Cancelled';
    default: return `Moved to ${(e.toStatus ?? '').replace(/_/g, ' ')}${note}`;
  }
}
