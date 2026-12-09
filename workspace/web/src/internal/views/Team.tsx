import { Fragment, useState } from 'react';
import { Avatar, Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { Select } from '../../components/Select';
import { ErrorNote, Field, Loading, Panel, StatusPill, patch, post, useAct, useLoad, useToast } from '../kit';
import { InviteForm, PersonRow } from './People';
import { useInternal } from '../context';
import { useAuth } from '../../lib/auth';
import { ApiError } from '../../lib/api';
import { ROLE_LABEL, type Invite, type Person, type ProjectSummary } from '../../lib/types';

type StaffRole = 'workspace_admin' | 'project_manager' | 'team_member';

/**
 * AURIC's own people. Admins: everyone, their access and role, invitations, and which projects each project manager
 * manages. Project managers: who they can put on their projects (names and roles only; the server sends no more).
 */
export default function TeamPage() {
  const { can } = useInternal();
  return can('manage:team') ? <AdminTeam /> : <TeamDirectory />;
}

function TeamDirectory() {
  const { data, error, loading, reload } = useLoad<Pick<Person, 'userId' | 'name' | 'role' | 'status'>[]>('/workspace/team');
  return (
    <>
      <PageHead eyebrow="People you can put on your projects" title="Team" />
      {loading && !data ? <Loading what="Loading the team" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? <Empty>No team members yet.</Empty> : (
        <Panel>
          <ul>
            {data.map((p) => (
              <li key={p.userId} className="flex items-center gap-3 border-b border-[var(--line)] py-3 last:border-0">
                <Avatar name={p.name} size={36} />
                <span className="min-w-0 flex-1 truncate text-[15px]">{p.name}</span>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-gold">{ROLE_LABEL[p.role ?? 'team_member']}</span>
                {p.status === 'pending' && <StatusPill value="pending" text="Invited" />}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12.5px] text-muted">Add people to a project from the project page; assigning someone a task also adds them to the project.</p>
        </Panel>
      )}
    </>
  );
}

function AdminTeam() {
  const { session } = useAuth();
  const { data, error, loading, reload } = useLoad<Person[]>('/workspace/team');
  const projects = useLoad<ProjectSummary[]>('/workspace/projects');
  const { act } = useAct();
  const toast = useToast();
  const [role, setRole] = useState<StaffRole>('team_member');
  const [inviteProjects, setInviteProjects] = useState<string[]>([]);
  const [assigning, setAssigning] = useState<Person | null>(null);
  const me = session?.user.id;
  const groups: [string, Person[]][] = [
    ['Project managers', (data ?? []).filter((p) => p.role === 'project_manager')],
    ['Team members', (data ?? []).filter((p) => p.role === 'team_member' || !p.role)],
    ['Admins', (data ?? []).filter((p) => p.role === 'workspace_admin')],
  ];

  const resend = async (userId: string): Promise<Invite | null> => {
    try {
      const r = (await post(`/workspace/team/${userId}/invite`)) as Invite;
      reload();
      return r;
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not make a new link.');
      return null;
    }
  };

  return (
    <>
      <PageHead eyebrow={`${data?.length ?? 0} at AURIC`} title="Work Team">
        <span className="flex items-center gap-3">
          {data && <span className="hidden -space-x-2 sm:flex">{data.slice(0, 8).map((p) => <Avatar key={p.userId} name={p.name} size={34} ring title={p.name} />)}</span>}
          <a className="btn btn-line" href="#/invitations"><Icon name="mail" size={15} /> Invitations</a>
        </span>
      </PageHead>
      {loading && !data ? <Loading what="Loading the team" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : (
        <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" step={0.08}>
          <div className="flex flex-col gap-6">
            {groups.map(([title, people]) => (
              <RiseItem key={title} className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
                <div className="mb-2 flex items-baseline justify-between"><h2 className="h3">{title}</h2><span className="lab">{people.length}</span></div>
                {people.length === 0 ? <p className="copy !text-[14px]">Nobody yet.</p> : (
                  <ul>
                    {people.map((p) => (
                      <Fragment key={p.userId}>
                        <PersonRow
                          person={p}
                          isSelf={p.userId === me}
                          onResend={() => resend(p.userId)}
                          onActive={(active) => void act(() => patch(`/workspace/team/${p.userId}`, { active }), active ? `${p.name} can sign in again.` : `${p.name} is signed out and blocked.`, reload)}
                          extra={
                            p.userId !== me && (
                              <span className="w-[170px]">
                                <Select value={p.role ?? 'team_member'} onChange={(e) => void act(() => patch(`/workspace/team/${p.userId}`, { role: e.target.value }), `${p.name} is now ${ROLE_LABEL[e.target.value]?.toLowerCase()}.`, reload)} aria-label={`Role for ${p.name}`}>
                                  <option value="team_member">Team member</option>
                                  <option value="project_manager">Project manager</option>
                                  <option value="workspace_admin">Admin</option>
                                </Select>
                              </span>
                            )
                          }
                        />
                        {p.role === 'project_manager' && (
                          <li className="-mt-2 mb-3 flex flex-wrap items-center gap-2 pl-[52px] text-[12.5px] text-muted">
                            <span>Manages: {p.managedProjects?.length ? p.managedProjects.map((x) => x.name).join(', ') : 'no project yet'}</span>
                            <button className="text-gold hover:underline" onClick={() => setAssigning(p)}>Assign projects</button>
                          </li>
                        )}
                      </Fragment>
                    ))}
                  </ul>
                )}
              </RiseItem>
            ))}
          </div>
          <RiseItem className="self-start rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-1">Invite to AURIC</h2>
            <p className="copy mb-5 !text-[14px]">Team members see their tasks and the projects they work on. Project managers run the projects you give them. Admins see and manage everything.</p>
            <InviteForm
              cta="Send invitation"
              onInvite={async (v) => {
                try {
                  const r = (await post('/workspace/team', { ...v, role, ...(role === 'project_manager' && inviteProjects.length ? { projectIds: inviteProjects } : {}) })) as { invite: Invite };
                  toast(r.invite.emailSent ? `Invitation emailed to ${v.email}.` : `${v.name} invited. Copy their link below.`);
                  setInviteProjects([]);
                  reload();
                  return { invite: r.invite, name: v.name };
                } catch (e) {
                  toast(e instanceof ApiError ? e.message : 'Could not invite.');
                  return null;
                }
              }}
            >
              <Field label="Role">
                <Select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} aria-label="Role">
                  <option value="team_member">Team member</option>
                  <option value="project_manager">Project manager</option>
                  <option value="workspace_admin">Admin</option>
                </Select>
              </Field>
              {role === 'project_manager' && (
                <div className="sm:col-span-2">
                  <ProjectPicker projects={projects.data ?? []} value={inviteProjects} onChange={setInviteProjects} label="Projects they will manage (optional)" />
                </div>
              )}
            </InviteForm>
          </RiseItem>
        </Stagger>
      )}
      {assigning && <AssignProjects person={assigning} projects={projects.data ?? []} onClose={() => setAssigning(null)} onDone={reload} />}
    </>
  );
}

function ProjectPicker({ projects, value, onChange, label }: { projects: ProjectSummary[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  const open = projects.filter((p) => p.status !== 'archived');
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="lab mb-2">{label}</legend>
      {open.length === 0 ? <p className="text-[13px] text-muted">No projects yet.</p> : (
        <div className="flex max-h-[220px] flex-col gap-1 overflow-y-auto rounded-[6px] border border-[var(--line)] p-2">
          {open.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-[4px] px-2 py-1.5 text-[14px] hover:bg-surface">
              <input type="checkbox" className="accent-[var(--gold)]" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="text-[12px] text-muted">{p.companyName}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function AssignProjects({ person, projects, onClose, onDone }: { person: Person; projects: ProjectSummary[]; onClose: () => void; onDone: () => void }) {
  const { act, busy } = useAct();
  const managed = new Set((person.managedProjects ?? []).map((p) => p.id));
  const [picked, setPicked] = useState<string[]>([]);
  const available = projects.filter((p) => !managed.has(p.id));
  return (
    <Sheet open onClose={onClose} label="Assign projects">
      <SheetHead eyebrow={person.name} title="Assign projects" onClose={onClose} />
      <div className="flex flex-col gap-5 p-6">
        <p className="copy !text-[14px]">{person.name} will manage these projects: tasks, team, files, deliverables and client updates. New projects are never added automatically.</p>
        <ProjectPicker projects={available} value={picked} onChange={setPicked} label="Projects" />
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-gold" disabled={busy || !picked.length} onClick={async () => { if (await act(() => post(`/workspace/team/${person.userId}/projects`, { projectIds: picked }), 'Projects assigned.', onDone)) onClose(); }}>Assign {picked.length || ''}</button>
          <button
            className="btn btn-line"
            disabled={busy}
            onClick={async () => {
              if (window.confirm(`Make ${person.name} manager of every current project? Projects created later are not included.`) && (await act(() => post(`/workspace/team/${person.userId}/projects`, { all: true }), 'Assigned to every current project.', onDone))) onClose();
            }}
          >
            All current projects
          </button>
        </div>
      </div>
    </Sheet>
  );
}
