import { useState } from 'react';
import { Empty, PageHead } from '../../components/ui';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { useAuth } from '../../lib/auth';
import { del, ErrorNote, Field, Loading, patch, post, shortDate, StatusPill, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { Select } from '../../components/Select';

type Client = { id: string; clientOrganizationId: string; name: string; status: string; accountManagerId: string; createdAt: string };

export function Clients() {
  const { can, enter, ctx } = useInternal();
  const { session } = useAuth();
  const allowed = can('read:client');
  const { data, error, loading, reload } = useLoad<Client[]>(allowed ? '/workspace/clients' : null);
  const [name, setName] = useState('');
  const { act, busy } = useAct();

  // Staff without the client registry (for example team members) still reach the clients they were added to.
  if (!allowed) {
    const mine = (session?.organizations ?? []).filter((o) => o.organizationId !== ctx.organizationId);
    return (
      <>
        <PageHead eyebrow="Your access" title="Clients" />
        {mine.length === 0 ? <Empty>You have not been added to any client yet.</Empty> : (
          <ul className="panel">
            {mine.map((o) => (
              <li key={o.organizationId} className="flex items-center justify-between gap-4 border-b border-[var(--line)] px-5 py-4 last:border-0">
                <span className="font-medium">{o.name}</span>
                <button className="btn btn-line !min-h-[36px]" onClick={() => void enter(o.organizationId, '#/work/projects')}>Open workspace</button>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <>
      <PageHead eyebrow={`${data?.length ?? 0} clients`} title="Clients" />
      {can('create:client') && (
        <form
          className="panel mb-8 flex flex-wrap items-end gap-3 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => post('/workspace/clients', { name: name.trim() }), 'Client created. You have been given access to it.', async () => { setName(''); await reload(); });
          }}
        >
          <div className="min-w-[240px] flex-1"><Field label="New client"><input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" required /></Field></div>
          <button className="btn btn-gold" disabled={busy || name.trim().length < 2}>Create client</button>
        </form>
      )}
      {loading && !data ? <Loading what="Loading clients" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? <Empty>No clients yet.</Empty> : (
        <Stagger className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" step={0.05}>
          {data.map((c) => (
            <RiseItem key={c.id}>
              <a href={`#/clients/${c.id}`} data-cursor="view" className="group flex h-full items-center gap-4 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)]">
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-gold font-display text-[20px] font-bold tracking-[-0.04em] text-[#141414]">
                  {c.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-[19px] font-bold tracking-[-0.035em] transition-colors group-hover:text-gold">{c.name}</span>
                  <span className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">Since {shortDate(c.createdAt)}</span>
                </span>
                <StatusPill value={c.status} />
              </a>
            </RiseItem>
          ))}
        </Stagger>
      )}
    </>
  );
}

type Member = { userId: string; email: string; displayName: string | null; roleKey: string | null };
type Note = { id: string; body: string; pinned: boolean; authorId: string; createdAt: string };
type StaffMember = { userId: string; email: string; displayName: string; kind: 'staff' | 'client' };

/** The member query returns one row per role; show each person once, preferring the row that has a Workspace role. */
const dedupe = (rows: Member[]) => [...rows.reduce((m, r) => (m.get(r.userId)?.roleKey ? m : m.set(r.userId, r)), new Map<string, Member>()).values()];

const CLIENT_ROLES = [['client_admin', 'Client administrator (can approve)'], ['client_member', 'Client member']];
const STAFF_ROLES = [['project_manager', 'Project manager'], ['team_member', 'Team member'], ['workspace_admin', 'Workspace administrator']];

export function ClientDetail({ id }: { id: string }) {
  const { can, enter } = useInternal();
  const client = useLoad<Client>(`/workspace/clients/${id}`);
  const members = useLoad<Member[]>(`/workspace/clients/${id}/members`);
  const staff = useLoad<StaffMember[]>(can('manage_team:project') ? '/workspace/members' : null);
  const orgId = client.data?.clientOrganizationId;
  const notes = useLoad<Note[]>(orgId && can('read:internal_note') ? `/workspace/internal-notes?clientOrganizationId=${orgId}` : null);
  const { act, busy } = useAct();

  const [mode, setMode] = useState<'client' | 'staff'>('client');
  const [f, setF] = useState({ email: '', password: '', displayName: '', role: 'client_admin', userId: '' });
  const [note, setNote] = useState('');

  if (client.loading && !client.data) return <Loading what="Loading client" />;
  if (client.error || !client.data) return <ErrorNote message={client.error ?? 'Client not found.'} retry={client.reload} />;
  const c = client.data;
  const canEdit = can('update:client');

  const addMember = () =>
    act(
      () => post(`/workspace/clients/${id}/members`, mode === 'client'
        ? { email: f.email.trim(), password: f.password, displayName: f.displayName.trim() || undefined, role: f.role }
        : { userId: f.userId, role: f.role }),
      mode === 'client' ? 'Contact added. Share the sign-in details with them directly.' : 'Staff member given access.',
      async () => { setF({ email: '', password: '', displayName: '', role: mode === 'client' ? 'client_admin' : 'project_manager', userId: '' }); await members.reload(); },
    );

  return (
    <>
      <a href="#/clients" className="lab mb-5 inline-block hover:!text-gold">← Clients</a>
      <PageHead eyebrow="Client" title={c.name}>
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? (
            <Select className="field !min-h-[40px] w-auto" aria-label="Status" value={c.status} onChange={(e) => void act(() => patch(`/workspace/clients/${id}`, { status: e.target.value }), 'Status updated.', client.reload)}>
              {['active', 'paused', 'archived'].map((s) => <option key={s}>{s}</option>)}
            </Select>
          ) : <StatusPill value={c.status} />}
          <button className="btn btn-gold" onClick={() => void enter(c.clientOrganizationId, '#/work/projects')}>Open workspace</button>
        </div>
      </PageHead>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel p-5 md:p-6">
          <h2 className="h3 mb-4">People with access</h2>
          {members.loading && !members.data ? <Loading /> : members.error ? <ErrorNote message={members.error} retry={members.reload} /> : (
            <ul className="mb-6">
              {dedupe(members.data ?? []).map((m) => (
                <li key={m.userId} className="flex items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-[14px] last:border-0">
                  <span className="min-w-0"><span className="block truncate font-medium">{m.displayName ?? m.email}</span><span className="block truncate text-[12.5px] text-muted">{m.email} · {m.roleKey?.replace(/_/g, ' ') ?? 'no role'}</span></span>
                  {canEdit && <button className="btn btn-ghost !min-h-[32px] text-[13px]" disabled={busy} onClick={() => void act(() => del(`/workspace/clients/${id}/members/${m.userId}`), 'Access removed.', members.reload)}>Remove</button>}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <form className="flex flex-col gap-3 border-t border-[var(--line)] pt-5" onSubmit={(e) => { e.preventDefault(); void addMember(); }}>
              <div className="flex gap-2" role="tablist" aria-label="Who to add">
                {(['client', 'staff'] as const).map((m) => (
                  <button key={m} type="button" role="tab" aria-selected={mode === m} className="chip" onClick={() => { setMode(m); setF({ ...f, role: m === 'client' ? 'client_admin' : 'project_manager' }); }}>
                    {m === 'client' ? 'Client contact' : 'AURIC staff'}
                  </button>
                ))}
              </div>
              {mode === 'client' ? (
                <>
                  <Field label="Name"><input className="field" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
                  <Field label="Email"><input className="field" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
                  <Field label="Initial password" hint="At least 12 characters. Share it with them directly; there is no invite email yet."><input className="field" type="text" autoComplete="off" minLength={12} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
                </>
              ) : (
                <Field label="Staff member">
                  <Select className="field" required value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
                    <option value="">Choose…</option>
                    {(staff.data ?? []).filter((s) => s.kind === 'staff').map((s) => <option key={s.userId} value={s.userId}>{s.displayName} ({s.email})</option>)}
                  </Select>
                </Field>
              )}
              <Field label="Role">
                <Select className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
                  {(mode === 'client' ? CLIENT_ROLES : STAFF_ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>
              </Field>
              <button className="btn btn-gold self-start" disabled={busy}>Give access</button>
            </form>
          )}
        </section>

        <section className="panel p-5 md:p-6">
          <h2 className="h3 mb-1">Private notes</h2>
          <p className="mb-4 text-[13px] text-muted">Only AURIC staff can see these. They never reach the client.</p>
          {can('read:internal_note') ? (
            <>
              <ul className="mb-5">
                {(notes.data ?? []).map((n) => (
                  <li key={n.id} className="border-b border-[var(--line)] py-3 text-[14.5px] last:border-0">
                    <p className="whitespace-pre-wrap leading-[1.5]">{n.pinned && <span className="text-gold">Pinned · </span>}{n.body}</p>
                    <div className="mt-1 flex items-center gap-3 text-[12px] text-muted">
                      {shortDate(n.createdAt)}
                      {can('update:internal_note') && <button className="hover:text-gold" onClick={() => void act(() => patch(`/workspace/internal-notes/${n.id}`, { pinned: !n.pinned }), n.pinned ? 'Unpinned.' : 'Pinned.', notes.reload)}>{n.pinned ? 'Unpin' : 'Pin'}</button>}
                    </div>
                  </li>
                ))}
                {notes.data?.length === 0 && <li className="copy !text-[14px]">No notes yet.</li>}
              </ul>
              {can('create:internal_note') && (
                <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => post('/workspace/internal-notes', { clientOrganizationId: c.clientOrganizationId, subjectType: 'client', subjectId: c.clientOrganizationId, body: note.trim() }), 'Note saved.', async () => { setNote(''); await notes.reload(); }); }}>
                  <textarea className="field min-h-[90px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write a private note about this client" required />
                  <button className="btn btn-line self-start" disabled={busy || !note.trim()}>Save note</button>
                </form>
              )}
            </>
          ) : <p className="copy !text-[14px]">You do not have access to internal notes.</p>}
        </section>
      </div>
    </>
  );
}
