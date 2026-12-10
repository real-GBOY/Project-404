import { useCallback, useEffect, useMemo } from 'react';
import AppShell, { useHashPath, type NavItem } from '../components/AppShell';
import { Empty, Icon, PageHead } from '../components/ui';
import { CountUp, ProgressRing, RiseItem, Scramble, Stagger, TitleReveal } from '../components/motion/Motion';
import { KeyFacts, MilestoneLine, ProgressSun, ProjectCard, TeamList, UpdateList, isStarted } from '../components/project/ProjectParts';
import { ErrorNote, Loading, Panel, StatusPill, ago, shortDate, useLoad } from '../internal/kit';
import { InternalContext, type Internal } from '../internal/context';
import { DeliverableList, DeliverablePage, FilesPage } from '../internal/views/Files';
import { RequestsPage } from '../internal/views/Requests';
import { CalendarPage } from '../internal/views/Calendar';
import { InvoiceList, InvoicePage } from '../internal/views/Invoices';
import { groupByMilestone } from '../internal/views/Projects';
import { NotificationsPage, ProfilePage } from '../internal/views/Account';
import { useAuth } from '../lib/auth';
import { REQUEST_STATUS_LABEL, type ClientDashboard, type Ctx, type FileItem, type ProjectDetail, type ProjectSummary, type Update } from '../lib/types';
import { fmtDate } from '../lib/i18n';

/*
 * The client portal: the company's projects and progress, the files AURIC shares, published deliverables (with
 * feedback), requests, and updates. Not a copy of the internal side: tasks, internal files and internal notes never
 * reach it (the database does not return them to a client session).
 */

const NAV: NavItem[] = [
  { key: 'overview', label: 'Overview', href: '#/', icon: 'overview', short: 'Home' },
  { key: 'projects', label: 'My Projects', href: '#/projects', icon: 'projects', short: 'Projects' },
  { key: 'calendar', label: 'Calendar', href: '#/calendar', icon: 'calendar' },
  { key: 'deliverables', label: 'Deliverables', href: '#/deliverables', icon: 'deliverables', short: 'Work' },
  { key: 'files', label: 'Files', href: '#/files', icon: 'files' },
  { key: 'requests', label: 'Requests', href: '#/requests', icon: 'requests' },
  { key: 'invoices', label: 'Invoices', href: '#/invoices', icon: 'invoice' },
  { key: 'updates', label: 'Updates', href: '#/updates', icon: 'messages' },
  { key: 'profile', label: 'Profile', href: '#/profile', icon: 'user' },
];

export default function ClientApp({ ctx, permissions }: { ctx: Ctx; permissions: string[] }) {
  const path = useHashPath();
  const [a, b] = path;
  const perms = useMemo(() => new Set(permissions), [permissions]);
  const can = useCallback((k: string) => perms.has(k), [perms]);
  const value = useMemo<Internal>(() => ({ ctx, can }), [ctx, can]);

  useEffect(() => {
    document.title = `${ctx.organizationName} · AURIC Workspace`;
  }, [ctx.organizationName]);

  let screen: React.ReactNode;
  let active = a ?? 'overview';
  switch (a) {
    case 'projects':
      screen = b ? <ClientProject id={b} /> : <ClientProjects />;
      break;
    case 'deliverables':
      screen = b ? <DeliverablePage id={b} /> : <DeliverableList />;
      break;
    case 'files':
      screen = <FilesPage />;
      break;
    case 'calendar':
      screen = <CalendarPage client />;
      break;
    case 'invoices':
      screen = b ? <InvoicePage id={b} /> : <InvoiceList />;
      break;
    case 'requests':
      screen = <RequestsPage focus={b} />;
      break;
    case 'updates':
      screen = <ClientUpdates />;
      break;
    case 'notifications':
      screen = <NotificationsPage />;
      active = 'overview';
      break;
    case 'profile':
      screen = <ProfilePage />;
      break;
    default:
      screen = <ClientOverview ctx={ctx} />;
      active = 'overview';
  }

  return (
    <InternalContext.Provider value={value}>
      <AppShell eyebrow="Your workspace" title={ctx.organizationName} banner={`Private to ${ctx.organizationName}`} active={active} pageKey={path.join('/') || 'home'} nav={NAV}>
        {screen}
      </AppShell>
    </InternalContext.Provider>
  );
}

function ClientOverview({ ctx }: { ctx: Ctx }) {
  const { session } = useAuth();
  const projectsQ = useLoad<ProjectSummary[]>('/workspace/projects');
  const dash = useLoad<ClientDashboard>('/workspace/dashboard');
  const first = (session?.user.displayName ?? session?.user.email ?? '').split(' ')[0];
  const today = new Date();

  if (projectsQ.loading && !projectsQ.data) return <Loading what="Loading your projects" />;
  if (projectsQ.error && !projectsQ.data) return <ErrorNote message={projectsQ.error} retry={projectsQ.reload} />;
  const projects = projectsQ.data ?? [];
  const active = projects.filter((p) => p.status !== 'completed' && p.status !== 'archived');
  const lead = active[0] ?? projects[0];
  const avg = active.length ? Math.round(active.reduce((n, p) => n + p.progressPct, 0) / active.length) : 0;
  const next = projects
    .filter((p) => p.milestones.next)
    .map((p) => ({ ...p.milestones.next!, project: p.name, id: p.id }))
    .sort((x, y) => x.dueOn.localeCompare(y.dueOn))[0];
  const d = dash.data;

  return (
    <>
      <header className="mb-8 flex flex-col gap-3 md:mb-10">
        <Scramble text={fmtDate((today).toISOString(), { weekday: 'long', day: 'numeric', month: 'long' })} className="lab !text-gold" />
        <TitleReveal className="h1" lines={[<>Hi, {first}<span className="text-gold">.</span></>]} />
      </header>

      {projects.length === 0 ? (
        <Empty>Your projects with AURIC will appear here as soon as the first one is set up.</Empty>
      ) : (
        <Stagger className="flex flex-col gap-8" step={0.08}>
          {d && d.pendingFeedback.length > 0 && (
            <RiseItem>
              <a href={d.pendingFeedback.length === 1 ? `#/deliverables/${d.pendingFeedback[0]!.id}` : '#/deliverables'} className="flex flex-wrap items-center gap-4 rounded-[8px] border border-gold/70 bg-[rgba(212,175,55,.07)] p-5 transition-colors hover:border-gold">
                <Icon name="deliverables" size={22} className="text-gold" />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-[17px] font-bold">{d.pendingFeedback.length === 1 ? `"${d.pendingFeedback[0]!.title}" is ready for your review` : `${d.pendingFeedback.length} deliverables are ready for your review`}</span>
                  <span className="block text-[13.5px] text-muted">Approve it, or tell AURIC what should change.</span>
                </span>
                <span className="lab !text-gold">Review <Icon name="arrow" size={13} className="inline" /></span>
              </a>
            </RiseItem>
          )}
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            {lead && (
              <RiseItem>
                <a href={`#/projects/${lead.id}`} className="group grid h-full items-center gap-6 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-gold sm:grid-cols-[auto_minmax(0,1fr)] md:p-6">
                  <div className="mx-auto"><ProgressSun progress={lead.progressPct} started={isStarted(lead)} size={190} /></div>
                  <div className="flex flex-col gap-4">
                    <StatusPill value={lead.status} />
                    <span className="font-display text-[28px] font-bold leading-[1] tracking-[-0.035em]">{lead.name}</span>
                    <span className="flex items-end gap-2">
                      <CountUp value={lead.progressPct} className="num text-[60px] text-gold" />
                      <span className="mb-3 font-mono text-[13px] text-muted">% done</span>
                    </span>
                    <span className="lab inline-flex items-center gap-2 transition-colors group-hover:!text-gold">Open project <Icon name="arrow" size={14} /></span>
                  </div>
                </a>
              </RiseItem>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Tile label="Active projects" icon="projects" href="#/projects"><CountUp value={active.length} pad={2} className="num text-[56px]" /></Tile>
              <Tile label="Progress" icon="sun" href="#/projects"><ProgressRing value={avg} size={86} /></Tile>
              <Tile label="Next milestone" icon="calendar" href={next ? `#/projects/${next.id}` : '#/projects'} wide>
                {next ? (
                  <span className="flex flex-col gap-1">
                    <span className="font-display text-[19px] font-bold leading-tight tracking-[-0.03em]">{next.title}</span>
                    <span className="font-mono text-[12px] uppercase tracking-[0.08em] text-gold">{shortDate(next.dueOn)} · {next.project}</span>
                  </span>
                ) : (
                  <span className="text-muted">None planned</span>
                )}
              </Tile>
            </div>
          </div>

          {d && (
            <RiseItem className="grid gap-6 xl:grid-cols-3">
              <Panel title="Latest deliverables" aside={<a className="lab hover:!text-gold" href="#/deliverables">All</a>}>
                {d.latestDeliverables.length === 0 ? <p className="copy !text-[14px]">None yet.</p> : (
                  <ul>{d.latestDeliverables.map((x) => <li key={x.id} className="border-b border-[var(--line)] last:border-0"><a href={`#/deliverables/${x.id}`} className="block py-2.5 hover:text-gold"><span className="block truncate text-[14.5px]">{x.title}</span><span className="block text-[12.5px] text-muted">{x.projectName} · {shortDate(x.publishedAt)}</span></a></li>)}</ul>
                )}
              </Panel>
              <Panel title="Recent updates" aside={<a className="lab hover:!text-gold" href="#/updates">All</a>}>
                {d.recentUpdates.length === 0 ? <p className="copy !text-[14px]">No updates yet.</p> : (
                  <ul>{d.recentUpdates.slice(0, 4).map((u) => <li key={u.id} className="border-b border-[var(--line)] py-2.5 last:border-0"><span className="block truncate text-[14.5px]">{u.title}</span><span className="block text-[12.5px] text-muted">{u.projectName} · {ago(u.publishedAt)}</span></li>)}</ul>
                )}
              </Panel>
              <Panel title="Your requests" aside={<a className="lab hover:!text-gold" href="#/requests">All</a>}>
                {d.openRequests.length === 0 ? <p className="copy !text-[14px]">No open requests. <a className="text-gold" href="#/requests">Ask AURIC for something</a>.</p> : (
                  <ul>{d.openRequests.map((r) => <li key={r.id} className="flex items-center gap-3 border-b border-[var(--line)] py-2.5 last:border-0"><span className="min-w-0 flex-1 truncate text-[14.5px]">{r.title}</span><StatusPill value={r.status} text={REQUEST_STATUS_LABEL[r.status]} /></li>)}</ul>
                )}
              </Panel>
            </RiseItem>
          )}

          <RiseItem>
            <h2 className="h3 mb-3">Your projects</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {projects.map((p) => <ProjectCard key={p.id} p={p} href={`#/projects/${p.id}`} />)}
            </div>
          </RiseItem>
        </Stagger>
      )}
      <span className="sr-only">{ctx.organizationName}</span>
    </>
  );
}

function Tile({ label, icon, href, children, wide = false }: { label: string; icon: string; href: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <RiseItem className={wide ? 'col-span-2' : ''}>
      <a href={href} className="group flex h-full flex-col justify-between gap-5 rounded-[8px] border border-[var(--line)] bg-bg p-5 transition-colors hover:border-[var(--line-strong)]">
        <span className="flex items-center justify-between">
          <span className="lab">{label}</span>
          <span className="grid h-9 w-9 place-items-center rounded-full border border-[var(--line-strong)] text-muted transition-colors group-hover:border-gold group-hover:text-gold"><Icon name={icon} size={16} /></span>
        </span>
        {children}
      </a>
    </RiseItem>
  );
}

function ClientProjects() {
  const { data, error, loading, reload } = useLoad<ProjectSummary[]>('/workspace/projects');
  return (
    <>
      <PageHead eyebrow={`${data?.length ?? 0} with AURIC`} title="My projects" />
      {loading && !data ? <Loading /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? <Empty>No projects yet.</Empty> : (
        <Stagger className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => <ProjectCard key={p.id} p={p} href={`#/projects/${p.id}`} />)}
        </Stagger>
      )}
    </>
  );
}

function ClientProject({ id }: { id: string }) {
  const { data: p, error, loading, reload } = useLoad<ProjectDetail>(`/workspace/projects/${id}`);
  // Files AURIC shared on milestones (row-level security returns only what this client may see).
  const files = useLoad<FileItem[]>(`/workspace/files?projectId=${id}`);
  const milestoneFiles = useMemo(() => groupByMilestone(files.data ?? []), [files.data]);
  if (loading && !p) return <Loading what="Loading project" />;
  if (error || !p) return <ErrorNote message={error ?? 'Project not found.'} retry={reload} />;
  return (
    <>
      <a href="#/projects" className="lab mb-5 inline-flex items-center gap-2 hover:!text-gold"><Icon name="back" size={14} /> Projects</a>
      <section className="mb-8 grid items-center gap-8 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="mx-auto"><ProgressSun progress={p.progressPct} started={isStarted(p)} size={220} /></div>
        <div className="flex min-w-0 flex-col gap-4">
          <Scramble text={`Mission ${String(p.missionNo ?? 0).padStart(3, '0')} · ${p.kind}`} className="lab !text-gold" />
          <TitleReveal className="h1" lines={[<>{p.name}<span className="text-gold">.</span></>]} />
          {p.description && <p className="copy max-w-[60ch]">{p.description}</p>}
          <KeyFacts p={p} />
          <a className="btn btn-line self-start" href="#/requests"><Icon name="requests" size={15} /> Ask for something on this project</a>
        </div>
      </section>
      <Stagger className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" step={0.08}>
        <div className="flex flex-col gap-6">
          {p.overview && (
            <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
              <h2 className="h3 mb-3">Overview</h2>
              <p className="whitespace-pre-wrap text-[15px] leading-[1.65] text-copy">{p.overview}</p>
            </RiseItem>
          )}
          <RiseItem><DeliverableList projectId={p.id} embedded /></RiseItem>
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Updates</h2>
            <UpdateList updates={p.updates} />
          </RiseItem>
        </div>
        <div className="flex flex-col gap-6">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Milestones</h2>
            <MilestoneLine milestones={p.milestones} files={milestoneFiles} />
          </RiseItem>
          <RiseItem><FilesPage projectId={p.id} embedded /></RiseItem>
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Your AURIC team</h2>
            <TeamList team={p.team} />
          </RiseItem>
        </div>
      </Stagger>
    </>
  );
}

function ClientUpdates() {
  const { data, error, loading, reload } = useLoad<(Update & { projectId: string; projectName: string })[]>('/workspace/updates');
  return (
    <>
      <PageHead eyebrow="News from AURIC" title="Updates" />
      {loading && !data ? <Loading what="Loading updates" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? <Empty>No updates yet.</Empty> : (
        <Panel>
          <ol className="flex flex-col gap-5">
            {data.map((u) => (
              <li key={u.id} className="border-b border-[var(--line)] pb-4 last:border-0">
                <div className="flex flex-wrap items-baseline gap-2"><span className="font-display text-[16px] font-bold">{u.title}</span><a className="lab hover:!text-gold" href={`#/projects/${u.projectId}`}>{u.projectName}</a><span className="text-[12px] text-muted">{shortDate(u.createdAt)}</span></div>
                <p className="mt-1.5 whitespace-pre-wrap text-[14.5px] leading-[1.6] text-copy">{u.body}</p>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </>
  );
}
