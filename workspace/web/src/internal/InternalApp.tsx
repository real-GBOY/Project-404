import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EASE, Icon, Logo } from '../components/ui';
import { useAuth } from '../lib/auth';
import { switchOrganization } from '../lib/api';
import { Loading, ToastProvider, type Ctx } from './kit';
import Directory from './views/Directory';
import Team from './views/Team';
import { ClientDetail, Clients } from './views/Clients';
import { ProjectDetail, WorkProjects } from './views/WorkProjects';
import WorkRequests from './views/WorkRequests';
import WorkDeliverables from './views/WorkDeliverables';
import WorkUpdates from './views/WorkUpdates';
import { InternalContext, type Internal } from './context';
import { playCurtain } from '../components/motion/Motion';
import { Select } from '../components/Select';

/*
 * The internal AURIC experience. Same app, same design system, different job: AURIC staff manage clients,
 * projects, requests, deliverables and updates. Which screens appear depends on where the staff member is
 * working: in AURIC's own organization (registry, directory, private notes) or inside one client's
 * organization (that client's projects and work). Switching organization uses Core's token refresh, so
 * the API only ever returns what the staff member's membership in that organization allows.
 */

const parse = (hash: string) => hash.replace(/^#\/?/, '').split('?')[0]!.split('/').filter(Boolean);

function useHash() {
  const [h, setH] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setH(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return h;
}

const NAV_AURIC = [
  { key: '', label: 'Mission Control', href: '#/', icon: 'sun', perm: 'read:directory' },
  { key: 'clients', label: 'Clients', href: '#/clients', icon: 'projects', perm: '' },
  { key: 'team', label: 'Team', href: '#/team', icon: 'messages', perm: 'manage_team:project' },
];
const NAV_CLIENT = [
  { key: 'work/projects', label: 'Projects', href: '#/work/projects', icon: 'projects', perm: 'read:project' },
  { key: 'work/requests', label: 'Requests', href: '#/work/requests', icon: 'requests', perm: 'read:request' },
  { key: 'work/deliverables', label: 'Deliverables', href: '#/work/deliverables', icon: 'deliverables', perm: 'read:deliverable' },
  { key: 'work/updates', label: 'Updates', href: '#/work/updates', icon: 'messages', perm: 'read:update' },
];

function Screen({ path, ctx, can }: { path: string[]; ctx: Ctx; can: (k: string) => boolean }) {
  const [a, b, c] = path;
  if (ctx.kind === 'internal') {
    if (a === 'clients') return b ? <ClientDetail id={b} /> : <Clients />;
    if (a === 'team' && can('manage_team:project')) return <Team />;
    return can('read:directory') ? <Directory /> : <Clients />;
  }
  if (a === 'work') {
    switch (b) {
      case 'requests': return <WorkRequests id={c} />;
      case 'deliverables': return <WorkDeliverables id={c} />;
      case 'updates': return <WorkUpdates />;
      default: return c ? <ProjectDetail id={c} /> : <WorkProjects />;
    }
  }
  return <WorkProjects />;
}

export default function InternalApp({ ctx, permissions }: { ctx: Ctx; permissions: string[] }) {
  const { session, signOut } = useAuth();
  const path = useHash();
  const [toast, setToast] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const perms = useMemo(() => new Set(permissions), [permissions]);
  const can = useCallback((k: string) => perms.has(k) || perms.has('*:*'), [perms]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const enter = useCallback(async (organizationId: string, hash = '#/') => {
    setSwitching(true);
    playCurtain();
    try {
      await switchOrganization(organizationId);
      window.location.hash = hash.replace(/^#/, '');
    } catch {
      setToast('You do not have access to that workspace.');
    } finally {
      setSwitching(false);
    }
  }, []);

  const value = useMemo<Internal>(() => ({ ctx, can, enter }), [ctx, can, enter]);
  const key = path.slice(0, 3).join('/') || 'home';
  const nav = (ctx.kind === 'internal' ? NAV_AURIC : NAV_CLIENT).filter((n) => !n.perm || can(n.perm));
  const section = ctx.kind === 'internal' ? (path[0] === 'clients' ? 'clients' : path[0] === 'team' ? 'team' : '') : path[0] === 'work' ? `work/${path[1] ?? 'projects'}` : 'work/projects';
  const others = (session?.organizations ?? []).filter((o) => o.organizationId !== ctx.organizationId);

  useEffect(() => {
    document.title = `${ctx.kind === 'internal' ? 'AURIC' : ctx.organizationName} · AURIC Workspace`;
  }, [ctx]);

  return (
    <InternalContext.Provider value={value}>
      <ToastProvider value={setToast}>
        <div className="flex min-h-screen bg-ink">
          <aside className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--line)] bg-ink md:flex md:w-[76px] lg:w-[260px]">
            <a href="#/" className="flex h-[72px] items-center justify-center border-b border-[var(--line)] lg:justify-start lg:px-6">
              <span className="hidden lg:inline"><Logo /></span>
              <span className="lg:hidden"><Logo word={false} /></span>
            </a>
            <div className="hidden px-6 pb-2 pt-7 lg:block">
              <span className="lab !text-gold">{ctx.kind === 'internal' ? 'AURIC team' : 'Working in client'}</span>
              <div className="mt-2 font-display text-[15px] font-bold tracking-[-0.035em]">{ctx.organizationName}</div>
            </div>
            <nav className="flex flex-col gap-1 px-3 pt-4 lg:pt-3" aria-label="Internal">
              {nav.map((n) => (
                <a key={n.key} href={n.href} aria-current={section === n.key ? 'page' : undefined}
                  className={`relative flex h-11 items-center justify-center gap-3 rounded-[4px] text-[14px] transition-colors lg:justify-start lg:px-3 ${section === n.key ? 'bg-surface text-cream' : 'text-muted hover:bg-surface hover:text-cream'}`}>
                  {section === n.key && <span className="absolute inset-y-2 left-0 w-[2px] bg-gold" />}
                  <Icon name={n.icon} />
                  <span className="hidden lg:inline">{n.label}</span>
                </a>
              ))}
            </nav>
            <div className="mt-auto flex flex-col gap-2 border-t border-[var(--line)] px-3 py-4">
              {others.length > 0 && (
                <label className="hidden flex-col gap-1 px-3 lg:flex">
                  <span className="lab !text-[9.5px]">Switch workspace</span>
                  <Select className="field !min-h-[38px] text-[13.5px]" disabled={switching} value="" onChange={(e) => e.target.value && void enter(e.target.value)}>
                    <option value="">{ctx.organizationName}</option>
                    {others.map((o) => <option key={o.organizationId} value={o.organizationId}>{o.name}</option>)}
                  </Select>
                </label>
              )}
              <button onClick={() => void signOut()} className="flex h-11 items-center justify-center gap-3 rounded-[4px] text-[14px] text-muted transition-colors hover:bg-surface hover:text-cream lg:justify-start lg:px-3">
                <Icon name="close" /><span className="hidden lg:inline">Sign out</span>
              </button>
              <div className="hidden px-3 text-[12px] text-muted lg:block">{session?.user.displayName ?? session?.user.email}</div>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 border-b border-[var(--line)] bg-[rgba(10,10,11,.92)] px-4 backdrop-blur md:h-[72px] md:px-8 xl:px-12">
              <span className="lab !text-[10.5px]">
                {ctx.kind === 'internal' ? 'Internal · visible to AURIC staff only' : `Client workspace · ${ctx.organizationName} can see what you publish here`}
              </span>
              <div className="flex gap-2 md:hidden">
                {nav.map((n) => <a key={n.key} href={n.href} className="btn btn-line !min-h-[34px] !px-3 text-[12.5px]">{n.label}</a>)}
              </div>
            </div>
            <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-16 pt-7 md:px-8 md:pt-10 xl:px-12">
              {switching ? <Loading what="Switching workspace" /> : (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.25, ease: EASE }}>
                    <Screen path={path} ctx={ctx} can={can} />
                  </motion.div>
                </AnimatePresence>
              )}
            </main>
          </div>

          <AnimatePresence>
            {toast && (
              <motion.div role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-[4px] border border-[var(--line-strong)] bg-surface px-5 py-3 text-[14px]">
                {toast}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ToastProvider>
    </InternalContext.Provider>
  );
}
