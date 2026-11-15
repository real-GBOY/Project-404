import { useState } from 'react';
import { PageHead } from '../../components/ui';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { ErrorNote, Field, Loading, post, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { Select } from '../../components/Select';

type Person = { userId: string; email: string; displayName: string; kind: string; roles: string[] };

const ROLES = [['team_member', 'Team member'], ['project_manager', 'Project manager'], ['workspace_admin', 'Workspace administrator']];

/** AURIC's own people. Staff accounts are created here; access to each client is then given from the client page. */
export default function Team() {
  const { can } = useInternal();
  const { data, error, loading, reload } = useLoad<Person[]>('/workspace/members');
  const { act, busy } = useAct();
  const [f, setF] = useState({ displayName: '', email: '', password: '', role: 'team_member' });

  return (
    <>
      <PageHead eyebrow="AURIC" title="Team" />
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel p-5 md:p-6">
          <h2 className="h3 mb-4">Staff</h2>
          {loading && !data ? <Loading /> : error && !data ? <ErrorNote message={error} retry={reload} /> : (
            <Stagger className="grid gap-3 sm:grid-cols-2" step={0.05}>
              {(data ?? []).map((p) => (
                <RiseItem key={p.userId} className="flex items-center gap-3 rounded-[8px] border border-[var(--line)] bg-ink p-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold font-display text-[15px] font-bold text-[#141414]">
                    {p.displayName.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14.5px] font-medium">{p.displayName}</span>
                    <span className="block truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold">{p.roles.map((r) => r.replace(/_/g, ' ')).join(', ') || 'no role'}</span>
                  </span>
                </RiseItem>
              ))}
            </Stagger>
          )}
        </section>
        {can('manage_members:organization') && (
          <section className="panel p-5 md:p-6">
            <h2 className="h3 mb-4">Add a staff member</h2>
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => post('/workspace/staff', { ...f, displayName: f.displayName.trim(), email: f.email.trim() }), 'Staff member added. Give them access to clients from each client page.', async () => { setF({ displayName: '', email: '', password: '', role: 'team_member' }); await reload(); }); }}>
              <Field label="Name"><input className="field" required value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
              <Field label="Email"><input className="field" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <Field label="Initial password" hint="At least 12 characters. Share it with them directly."><input className="field" type="text" autoComplete="off" minLength={12} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
              <Field label="Role"><Select className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <button className="btn btn-gold self-start" disabled={busy}>Add staff member</button>
            </form>
          </section>
        )}
      </div>
    </>
  );
}
