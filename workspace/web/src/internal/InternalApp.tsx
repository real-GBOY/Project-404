import { useCallback, useEffect, useMemo } from 'react';
import AppShell, { useHashPath, type NavItem } from '../components/AppShell';
import { InternalContext, type Internal } from './context';
import type { Ctx } from '../lib/types';
import AdminOverview from './views/AdminOverview';
import Dashboard from './views/Dashboard';
import { ProjectList, ProjectPage } from './views/Projects';
import { CompanyList, CompanyPage } from './views/Companies';
import TeamPage from './views/Team';
import { TaskList, TaskPage } from './views/Tasks';
import { DeliverableList, DeliverablePage, FilesPage } from './views/Files';
import { CalendarPage } from './views/Calendar';
import { TimePage } from './views/Time';
import { InvoiceList, InvoicePage } from './views/Invoices';
import { TimerPill } from '../components/TimerPill';
import { RequestsPage } from './views/Requests';
import { InvitationsPage, NotificationsPage, ProfilePage, SettingsPage } from './views/Account';

/*
 * The AURIC side, for admins, project managers and team members. Everyone works from the AURIC organization; the
 * server (permissions + row-level security) decides what each of them reaches, and the navigation below is built
 * from the role the server reports. Hiding a link is never the protection: every endpoint checks again.
 */

const NAV: Record<'admin' | 'manager' | 'team', NavItem[]> = {
  admin: [
    { key: 'home', label: 'Dashboard', href: '#/', icon: 'overview', short: 'Home' },
    { key: 'projects', label: 'Projects', href: '#/projects', icon: 'projects' },
    { key: 'calendar', label: 'Calendar', href: '#/calendar', icon: 'calendar' },
    { key: 'time', label: 'Timesheet', href: '#/time', icon: 'clock' },
    { key: 'companies', label: 'Clients', href: '#/companies', icon: 'company' },
    { key: 'team', label: 'Work Team', href: '#/team', icon: 'team', short: 'Team' },
    { key: 'tasks', label: 'Tasks', href: '#/tasks', icon: 'tasks' },
    { key: 'files', label: 'Files & Deliverables', href: '#/files', icon: 'files', short: 'Files' },
    { key: 'invoices', label: 'Invoices', href: '#/invoices', icon: 'invoice' },
    { key: 'invitations', label: 'Invitations', href: '#/invitations', icon: 'mail' },
    { key: 'settings', label: 'Settings', href: '#/settings', icon: 'settings' },
  ],
  manager: [
    { key: 'home', label: 'Dashboard', href: '#/', icon: 'overview', short: 'Home' },
    { key: 'projects', label: 'My Projects', href: '#/projects', icon: 'projects', short: 'Projects' },
    { key: 'calendar', label: 'Calendar', href: '#/calendar', icon: 'calendar' },
    { key: 'time', label: 'Timesheet', href: '#/time', icon: 'clock' },
    { key: 'tasks', label: 'Tasks', href: '#/tasks', icon: 'tasks' },
    { key: 'team', label: 'Team', href: '#/team', icon: 'team' },
    { key: 'files', label: 'Files', href: '#/files', icon: 'files' },
    { key: 'deliverables', label: 'Deliverables', href: '#/deliverables', icon: 'deliverables' },
    { key: 'requests', label: 'Requests', href: '#/requests', icon: 'requests' },
  ],
  team: [
    { key: 'home', label: 'Dashboard', href: '#/', icon: 'overview', short: 'Home' },
    { key: 'tasks', label: 'My Tasks', href: '#/tasks', icon: 'tasks', short: 'Tasks' },
    { key: 'projects', label: 'My Projects', href: '#/projects', icon: 'projects', short: 'Projects' },
    { key: 'calendar', label: 'Calendar', href: '#/calendar', icon: 'calendar' },
    { key: 'time', label: 'Timesheet', href: '#/time', icon: 'clock' },
    { key: 'files', label: 'Files', href: '#/files', icon: 'files' },
    { key: 'requests', label: 'Requests', href: '#/requests', icon: 'requests' },
    { key: 'notifications', label: 'Notifications', href: '#/notifications', icon: 'bell', short: 'Alerts' },
    { key: 'profile', label: 'Profile', href: '#/profile', icon: 'user' },
  ],
};

export default function InternalApp({ ctx, permissions }: { ctx: Ctx; permissions: string[] }) {
  const path = useHashPath();
  const perms = useMemo(() => new Set(permissions), [permissions]);
  const can = useCallback((k: string) => perms.has(k) || perms.has('*:*'), [perms]);
  const value = useMemo<Internal>(() => ({ ctx, can }), [ctx, can]);
  const role = ctx.role === 'admin' ? 'admin' : ctx.role === 'manager' ? 'manager' : 'team';
  const nav = NAV[role];
  const [a, b] = path;

  useEffect(() => {
    document.title = `${role === 'admin' ? 'Admin' : role === 'manager' ? 'Project manager' : 'My work'} · AURIC Workspace`;
  }, [role]);

  let screen: React.ReactNode;
  let active = a ?? 'home';
  switch (a) {
    case 'projects':
      screen = b ? <ProjectPage id={b} /> : <ProjectList />;
      break;
    case 'companies':
      screen = can('read:company') ? (b ? <CompanyPage id={b} /> : <CompanyList />) : null;
      break;
    case 'team':
      screen = can('read:team') ? <TeamPage /> : null;
      break;
    case 'tasks':
      screen = b ? <TaskPage id={b} /> : <TaskList />;
      break;
    case 'files':
      screen = <FilesPage />;
      break;
    case 'deliverables':
      screen = b ? <DeliverablePage id={b} /> : <DeliverableList />;
      if (role === 'admin') active = 'files';
      break;
    case 'calendar':
      screen = <CalendarPage />;
      break;
    case 'time':
      screen = can('track:time') ? <TimePage /> : null;
      break;
    case 'invoices':
      screen = can('read:invoice') ? (b ? <InvoicePage id={b} /> : <InvoiceList />) : null;
      break;
    case 'requests':
      screen = can('read:request') ? <RequestsPage focus={b} /> : null;
      active = role === 'admin' ? 'home' : 'requests';
      break;
    case 'invitations':
      screen = can('manage:team') ? <InvitationsPage /> : null;
      break;
    case 'settings':
      screen = can('manage:team') ? <SettingsPage /> : null;
      break;
    case 'notifications':
      screen = <NotificationsPage />;
      break;
    case 'profile':
      screen = <ProfilePage />;
      break;
    default:
      screen = role === 'admin' ? <AdminOverview /> : <Dashboard />;
      active = 'home';
  }
  if (screen === null) {
    screen = <p className="copy py-10">This page is not part of your workspace. <a className="text-gold" href="#/">Back to your dashboard</a>.</p>;
  }

  return (
    <InternalContext.Provider value={value}>
      <AppShell
        eyebrow={role === 'admin' ? 'AURIC admin' : role === 'manager' ? 'Project manager' : 'AURIC team'}
        title={role === 'admin' ? 'AURIC' : role === 'manager' ? 'My projects' : 'My work'}
        banner={role === 'admin' ? 'Internal · visible to AURIC only' : role === 'manager' ? 'Internal · the projects you manage' : 'Internal · your tasks and projects'}
        nav={nav}
        active={active}
        pageKey={path.join('/') || 'home'}
        topExtra={can('track:time') ? <TimerPill /> : null}
      >
        {screen}
      </AppShell>
    </InternalContext.Provider>
  );
}
