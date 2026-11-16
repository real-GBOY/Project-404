import { useCallback, useEffect, useMemo } from 'react';
import AppShell, { useHashPath, type NavItem } from '../components/AppShell';
import { InternalContext, type Internal } from './context';
import type { Ctx } from '../lib/types';
import AdminOverview from './views/AdminOverview';
import { ProjectList, ProjectPage } from './views/Projects';
import { CompanyList, CompanyPage } from './views/Companies';
import TeamPage from './views/Team';

/*
 * The AURIC side. Admins run everything from here (overview, projects, companies, team); team members see the
 * projects they are assigned to. Both work from the AURIC organization: the database decides which projects
 * each of them reaches, so there is no switching between client spaces.
 */
export default function InternalApp({ ctx, permissions }: { ctx: Ctx; permissions: string[] }) {
  const path = useHashPath();
  const perms = useMemo(() => new Set(permissions), [permissions]);
  const can = useCallback((k: string) => perms.has(k) || perms.has('*:*'), [perms]);
  const value = useMemo<Internal>(() => ({ ctx, can }), [ctx, can]);
  const admin = ctx.role === 'admin';
  const [a, b] = path;

  useEffect(() => {
    document.title = `${admin ? 'Admin' : 'My projects'} · AURIC Workspace`;
  }, [admin]);

  const nav: NavItem[] = admin
    ? [
        { key: 'overview', label: 'Overview', href: '#/', icon: 'overview' },
        { key: 'projects', label: 'Projects', href: '#/projects', icon: 'projects' },
        { key: 'companies', label: 'Companies', href: '#/companies', icon: 'company' },
        { key: 'team', label: 'Team', href: '#/team', icon: 'team' },
      ]
    : [{ key: 'projects', label: 'My projects', href: '#/projects', icon: 'projects' }];

  const active = a === 'projects' || (!admin && !a) ? 'projects' : a === 'companies' ? 'companies' : a === 'team' ? 'team' : 'overview';

  let screen: React.ReactNode;
  if (a === 'projects') screen = b ? <ProjectPage id={b} /> : <ProjectList />;
  else if (admin && a === 'companies') screen = b ? <CompanyPage id={b} /> : <CompanyList />;
  else if (admin && a === 'team') screen = <TeamPage />;
  else screen = admin ? <AdminOverview /> : <ProjectList />;

  return (
    <InternalContext.Provider value={value}>
      <AppShell
        eyebrow={admin ? 'AURIC admin' : 'AURIC team'}
        title={admin ? 'AURIC' : 'My projects'}
        banner={admin ? 'Internal · visible to AURIC only' : 'Internal · your assigned projects'}
        nav={nav}
        active={active}
        pageKey={path.join('/') || 'home'}
      >
        {screen}
      </AppShell>
    </InternalContext.Provider>
  );
}
