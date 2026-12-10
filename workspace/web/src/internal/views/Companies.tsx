import { useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { ProgressRing, RiseItem, Scramble, Stagger, TitleReveal } from '../../components/motion/Motion';
import { Select } from '../../components/Select';
import { ErrorNote, Field, Loading, StatusPill, del, patch, post, shortDate, useAct, useLoad, useToast } from '../kit';
import { InviteForm, PersonRow } from './People';
import { NewProject } from './Projects';
import { ApiError } from '../../lib/api';
import type { Company, CompanyDetail, Invite } from '../../lib/types';

// ── List ────────────────────────────────────────────────────────────────────

export function CompanyList() {
  const { data, error, loading, reload } = useLoad<Company[]>('/workspace/companies');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHead eyebrow={`${data?.length ?? 0} clients`} title="Companies">
        <button className="btn btn-gold" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> New company</button>
      </PageHead>
      {loading && !data ? <Loading what="Loading companies" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? (
        <Empty>No companies yet. Add your first client.</Empty>
      ) : (
        <Stagger className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <RiseItem key={c.id}>
              <a href={`#/companies/${c.id}`} data-cursor="view" className="group flex h-full flex-col gap-5 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)]">
                <span className="flex items-center justify-between gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-full border border-[var(--line-strong)] font-display text-[16px] font-bold text-gold">{c.name.slice(0, 1).toUpperCase()}</span>
                  <StatusPill value={c.status} />
                </span>
                <span className="font-display text-[22px] font-bold leading-[1.05] tracking-[-0.035em] transition-colors group-hover:text-gold">{c.name}</span>
                <span className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
                  <span className="flex gap-5">
                    <Stat n={c.activeProjects ?? 0} l="active" />
                    <Stat n={c.projects ?? 0} l="projects" />
                    <Stat n={c.users ?? 0} l="users" />
                  </span>
                  {c.averageProgress != null && <ProgressRing value={c.averageProgress} size={54} stroke={4} />}
                </span>
              </a>
            </RiseItem>
          ))}
        </Stagger>
      )}
      {creating && <NewCompany onClose={() => setCreating(false)} />}
    </>
  );
}

const Stat = ({ n, l }: { n: number; l: string }) => (
  <span className="flex flex-col">
    <span className="font-display text-[20px] font-bold tracking-[-0.04em]">{n}</span>
    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">{l}</span>
  </span>
);

function NewCompany({ onClose }: { onClose: () => void }) {
  const { act, busy } = useAct();
  const [f, setF] = useState({ name: '', website: '', contactEmail: '', phone: '', notes: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Sheet open onClose={onClose} label="New company">
      <SheetHead eyebrow="Companies" title="New company" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          let id = '';
          const ok = await act(async () => {
            id = ((await post('/workspace/companies', f)) as { id: string }).id;
          }, `${f.name} added.`);
          if (ok) window.location.hash = `#/companies/${id}`;
        }}
      >
        <CompanyFields f={f} set={set} />
        <button className="btn btn-gold self-start" disabled={busy || !f.name.trim()}>Create company</button>
      </form>
    </Sheet>
  );
}

function CompanyFields({ f, set }: { f: { name: string; website: string; contactEmail: string; phone: string; notes: string }; set: (k: 'name' | 'website' | 'contactEmail' | 'phone' | 'notes') => (e: { target: { value: string } }) => void }) {
  return (
    <>
      <Field label="Company name"><input className="field" value={f.name} onChange={set('name')} required maxLength={200} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Website"><input className="field" value={f.website} onChange={set('website')} maxLength={300} placeholder="example.com" /></Field>
        <Field label="Contact email"><input type="email" className="field" value={f.contactEmail} onChange={set('contactEmail')} maxLength={200} /></Field>
        <Field label="Phone"><input className="field" value={f.phone} onChange={set('phone')} maxLength={60} /></Field>
      </div>
      <Field label="Private notes" hint="AURIC only. The company never sees these."><textarea className="field min-h-[90px]" value={f.notes} onChange={set('notes')} maxLength={5000} /></Field>
    </>
  );
}

// ── Detail ──────────────────────────────────────────────────────────────────

export function CompanyPage({ id }: { id: string }) {
  const { data: c, error, loading, reload } = useLoad<CompanyDetail>(`/workspace/companies/${id}`);
  const { act } = useAct();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [newProject, setNewProject] = useState(false);
  if (loading && !c) return <Loading what="Loading company" />;
  if (error || !c) return <ErrorNote message={error ?? 'Company not found.'} retry={reload} />;

  const resend = async (userId: string): Promise<Invite | null> => {
    try {
      const r = (await post(`/workspace/companies/${c.id}/users/${userId}/invite`)) as Invite;
      reload();
      return r;
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not make a new link.');
      return null;
    }
  };

  return (
    <>
      <a href="#/companies" className="lab mb-5 inline-flex items-center gap-2 hover:!text-gold"><Icon name="back" size={14} /> Companies</a>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-3">
          <Scramble text={`Client since ${shortDate(c.createdAt)}`} className="lab !text-gold" />
          <TitleReveal className="h1" lines={[<>{c.name}<span className="text-gold">.</span></>]} />
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-copy">
            {c.website && <a className="hover:text-gold" href={/^https?:/.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer">{c.website}</a>}
            {c.contactEmail && <a className="hover:text-gold" href={`mailto:${c.contactEmail}`}>{c.contactEmail}</a>}
            {c.phone && <span>{c.phone}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-[150px]">
            <Select value={c.status} onChange={(e) => void act(() => patch(`/workspace/companies/${c.id}`, { status: e.target.value }), 'Company status updated.', reload)} aria-label="Company status">
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
          <button className="btn btn-line" onClick={() => setEditing(true)}><Icon name="edit" size={15} /> Edit</button>
          <button className="btn btn-gold" onClick={() => setNewProject(true)}><Icon name="plus" size={15} /> Project</button>
        </div>
      </header>

      <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" step={0.08}>
        <div className="flex flex-col gap-6">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <div className="mb-2 flex items-baseline justify-between"><h2 className="h3">People</h2><span className="lab">{c.users.length} with access</span></div>
            {c.users.length === 0 ? <p className="copy !text-[14px]">Nobody from {c.name} has access yet. Invite them below.</p> : (
              <ul>
                {c.users.map((u) => (
                  <PersonRow
                    key={u.userId}
                    person={u}
                    onResend={() => resend(u.userId)}
                    onActive={(active) => void act(() => patch(`/workspace/companies/${c.id}/users/${u.userId}`, { active }), active ? `${u.name} can sign in again.` : `${u.name} is signed out and blocked.`, reload)}
                    onRemove={() => void act(() => del(`/workspace/companies/${c.id}/users/${u.userId}`), `${u.name} removed from ${c.name}.`, reload)}
                  />
                ))}
              </ul>
            )}
            <div className="mt-5 border-t border-[var(--line)] pt-5">
              <h3 className="lab mb-3">Invite someone from {c.name}</h3>
              <InviteForm
                cta="Create invitation"
                onInvite={async (v) => {
                  try {
                    const r = (await post(`/workspace/companies/${c.id}/users`, v)) as { invite: Invite };
                    toast(`${v.name} invited.`);
                    reload();
                    return { invite: r.invite, name: v.name };
                  } catch (e) {
                    toast(e instanceof ApiError ? e.message : 'Could not invite.');
                    return null;
                  }
                }}
              />
            </div>
          </RiseItem>
        </div>
        <div className="flex flex-col gap-6">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Projects</h2>
            {c.projects.length === 0 ? <p className="copy !text-[14px]">No projects yet.</p> : (
              <ul className="flex flex-col">
                {c.projects.map((p) => (
                  <li key={p.id}>
                    <a href={`#/projects/${p.id}`} className="flex items-center gap-4 border-b border-[var(--line)] py-3 last:border-0 hover:text-gold">
                      <ProgressRing value={p.progressPct} size={46} stroke={4} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{p.name}</span><span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">Due {shortDate(p.dueOn)}</span></span>
                      <StatusPill value={p.status} />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </RiseItem>
          <RiseItem className="rounded-[8px] border border-dashed border-[var(--line-strong)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-1">Private notes</h2>
            <p className="lab mb-3 !text-[10px]">AURIC only</p>
            {c.notes ? <p className="whitespace-pre-wrap text-[14.5px] leading-[1.6] text-copy">{c.notes}</p> : <p className="copy !text-[14px]">No notes.</p>}
          </RiseItem>
        </div>
      </Stagger>
      {editing && <EditCompany c={c} onClose={() => setEditing(false)} onSaved={reload} />}
      {newProject && <NewProject companyId={c.id} onClose={() => setNewProject(false)} />}
    </>
  );
}

function EditCompany({ c, onClose, onSaved }: { c: CompanyDetail; onClose: () => void; onSaved: () => void }) {
  const { act, busy } = useAct();
  const [f, setF] = useState({ name: c.name, website: c.website ?? '', contactEmail: c.contactEmail ?? '', phone: c.phone ?? '', notes: c.notes ?? '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Sheet open onClose={onClose} label="Edit company">
      <SheetHead eyebrow="Company" title="Edit company" onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => patch(`/workspace/companies/${c.id}`, f), 'Company saved.', onSaved)) onClose();
        }}
      >
        <CompanyFields f={f} set={set} />
        <button className="btn btn-gold self-start" disabled={busy || !f.name.trim()}>Save</button>
      </form>
    </Sheet>
  );
}
