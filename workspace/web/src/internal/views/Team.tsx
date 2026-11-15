import { useState } from 'react';
import { PageHead } from '../../components/ui';
import { ErrorNote, Field, Loading, post, useAct, useLoad } from '../kit';
import { useInternal } from '../context';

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
      <PageHead eyebrow="AURIC team" title="The people who do the work." />
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel p-5 md:p-6">
          <h2 className="h3 mb-4">Staff</h2>
          {loading && !data ? <Loading /> : error && !data ? <ErrorNote message={error} retry={reload} /> : (
            <ul>
              {(data ?? []).map((p) => (
                <li key={p.userId} className="flex items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-[14.5px] last:border-0">
                  <span className="min-w-0"><span className="block truncate font-medium">{p.displayName}</span><span className="block truncate text-[12.5px] text-muted">{p.email}</span></span>
                  <span className="tag shrink-0">{p.roles.map((r) => r.replace(/_/g, ' ')).join(', ') || 'no role'}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {can('manage_members:organization') && (
          <section className="panel p-5 md:p-6">
            <h2 className="h3 mb-4">Add a staff member</h2>
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => post('/workspace/staff', { ...f, displayName: f.displayName.trim(), email: f.email.trim() }), 'Staff member added. Give them access to clients from each client page.', async () => { setF({ displayName: '', email: '', password: '', role: 'team_member' }); await reload(); }); }}>
              <Field label="Name"><input className="field" required value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
              <Field label="Email"><input className="field" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <Field label="Initial password" hint="At least 12 characters. Share it with them directly."><input className="field" type="text" autoComplete="off" minLength={12} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
              <Field label="Role"><select className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <button className="btn btn-gold self-start" disabled={busy}>Add staff member</button>
            </form>
          </section>
        )}
      </div>
    </>
  );
}
