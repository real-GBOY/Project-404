import { useState } from 'react';
import { Avatar, Empty, PageHead } from '../../components/ui';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { Select } from '../../components/Select';
import { ErrorNote, Field, Loading, patch, post, useAct, useLoad, useToast } from '../kit';
import { InviteForm, PersonRow } from './People';
import { useAuth } from '../../lib/auth';
import { ApiError } from '../../lib/api';
import type { Invite, Person } from '../../lib/types';

const ROLE_LABEL: Record<string, string> = { workspace_admin: 'Admin', team_member: 'Team member' };

/** AURIC's own people: admins and team members, their access, and new invitations. */
export default function TeamPage() {
  const { session } = useAuth();
  const { data, error, loading, reload } = useLoad<Person[]>('/workspace/team');
  const { act } = useAct();
  const toast = useToast();
  const [role, setRole] = useState<'team_member' | 'workspace_admin'>('team_member');
  const me = session?.user.id;
  const admins = (data ?? []).filter((p) => p.role === 'workspace_admin');
  const members = (data ?? []).filter((p) => p.role !== 'workspace_admin');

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

  const group = (title: string, people: Person[]) => (
    <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
      <div className="mb-2 flex items-baseline justify-between"><h2 className="h3">{title}</h2><span className="lab">{people.length}</span></div>
      {people.length === 0 ? <p className="copy !text-[14px]">Nobody yet.</p> : (
        <ul>
          {people.map((p) => (
            <PersonRow
              key={p.userId}
              person={p}
              isSelf={p.userId === me}
              onResend={() => resend(p.userId)}
              onActive={(active) => void act(() => patch(`/workspace/team/${p.userId}`, { active }), active ? `${p.name} can sign in again.` : `${p.name} is signed out and blocked.`, reload)}
              extra={
                p.userId !== me && (
                  <span className="w-[150px]">
                    <Select value={p.role ?? 'team_member'} onChange={(e) => void act(() => patch(`/workspace/team/${p.userId}`, { role: e.target.value }), `${p.name} is now ${ROLE_LABEL[e.target.value]?.toLowerCase()}.`, reload)} aria-label={`Role for ${p.name}`}>
                      <option value="team_member">Team member</option>
                      <option value="workspace_admin">Admin</option>
                    </Select>
                  </span>
                )
              }
            />
          ))}
        </ul>
      )}
    </RiseItem>
  );

  return (
    <>
      <PageHead eyebrow={`${data?.length ?? 0} at AURIC`} title="Team">
        {data && (
          <span className="flex -space-x-2">{data.slice(0, 8).map((p) => <Avatar key={p.userId} name={p.name} size={34} ring title={p.name} />)}</span>
        )}
      </PageHead>
      {loading && !data ? <Loading what="Loading the team" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : (
        <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" step={0.08}>
          <div className="flex flex-col gap-6">
            {group('Team members', members)}
            {group('Admins', admins)}
          </div>
          <RiseItem className="self-start rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-1">Invite to AURIC</h2>
            <p className="copy mb-5 !text-[14px]">Team members see only the projects you assign them to. Admins see and manage everything.</p>
            <InviteForm
              cta="Create invitation"
              onInvite={async (v) => {
                try {
                  const r = (await post('/workspace/team', { ...v, role })) as { invite: Invite };
                  toast(`${v.name} invited.`);
                  reload();
                  return { invite: r.invite, name: v.name };
                } catch (e) {
                  toast(e instanceof ApiError ? e.message : 'Could not invite.');
                  return null;
                }
              }}
            >
              <Field label="Role">
                <Select value={role} onChange={(e) => setRole(e.target.value as typeof role)} aria-label="Role">
                  <option value="team_member">Team member</option>
                  <option value="workspace_admin">Admin</option>
                </Select>
              </Field>
            </InviteForm>
          </RiseItem>
          {data?.length === 0 && <Empty>No team yet.</Empty>}
        </Stagger>
      )}
    </>
  );
}
