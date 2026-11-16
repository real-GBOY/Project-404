import { useEffect } from 'react';
import AppShell, { useHashPath } from '../components/AppShell';
import { Empty, Icon, PageHead } from '../components/ui';
import { CountUp, ProgressRing, RiseItem, Scramble, Stagger, TitleReveal } from '../components/motion/Motion';
import { KeyFacts, MilestoneLine, ProgressSun, ProjectCard, TeamList, UpdateList, isStarted } from '../components/project/ProjectParts';
import { ErrorNote, Loading, shortDate, StatusPill, useLoad } from '../internal/kit';
import { useAuth } from '../lib/auth';
import type { Ctx, ProjectDetail, ProjectSummary } from '../lib/types';

/*
 * The client portal: the company's projects, their progress, status, dates, team, milestones and the updates AURIC
 * shares. Read-only by design; the database only ever returns this company's projects and client-visible updates.
 */

export default function ClientApp({ ctx }: { ctx: Ctx }) {
  const path = useHashPath();
  const [a, b] = path;
  const active = a === 'projects' ? 'projects' : 'overview';

  useEffect(() => {
    document.title = `${ctx.organizationName} · AURIC Workspace`;
  }, [ctx.organizationName]);

  return (
    <AppShell
      eyebrow="Your workspace"
      title={ctx.organizationName}
      banner={`Private to ${ctx.organizationName}`}
      active={active}
      pageKey={path.join('/') || 'home'}
      nav={[
        { key: 'overview', label: 'Overview', href: '#/', icon: 'overview' },
        { key: 'projects', label: 'Projects', href: '#/projects', icon: 'projects' },
      ]}
    >
      {a === 'projects' && b ? <ClientProject id={b} /> : a === 'projects' ? <ClientProjects /> : <ClientOverview ctx={ctx} />}
    </AppShell>
  );
}

function ClientOverview({ ctx }: { ctx: Ctx }) {
  const { session } = useAuth();
  const { data, error, loading, reload } = useLoad<ProjectSummary[]>('/workspace/projects');
  const first = (session?.user.displayName ?? session?.user.email ?? '').split(' ')[0];
  const today = new Date();

  if (loading && !data) return <Loading what="Loading your projects" />;
  if (error && !data) return <ErrorNote message={error} retry={reload} />;
  const projects = data ?? [];
  const active = projects.filter((p) => p.status !== 'completed');
  const lead = active[0] ?? projects[0];
  const avg = active.length ? Math.round(active.reduce((n, p) => n + p.progressPct, 0) / active.length) : 0;
  const next = projects
    .filter((p) => p.milestones.next)
    .map((p) => ({ ...p.milestones.next!, project: p.name, id: p.id }))
    .sort((x, y) => x.dueOn.localeCompare(y.dueOn))[0];

  return (
    <>
      <header className="mb-8 flex flex-col gap-3 md:mb-10">
        <Scramble text={today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} className="lab !text-gold" />
        <TitleReveal className="h1" lines={[<>Hi, {first}<span className="text-gold">.</span></>]} />
      </header>

      {projects.length === 0 ? (
        <Empty>Your projects with AURIC will appear here as soon as the first one is set up.</Empty>
      ) : (
        <Stagger className="flex flex-col gap-8" step={0.08}>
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
              <Tile label="Projects" icon="projects" href="#/projects"><CountUp value={active.length} pad={2} className="num text-[56px]" /></Tile>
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

          <RiseItem>
            <h2 className="h3 mb-3">Your projects</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {projects.map((p) => (
                <ProjectCard key={p.id} p={p} href={`#/projects/${p.id}`} />
              ))}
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
      <PageHead eyebrow={`${data?.length ?? 0} with AURIC`} title="Projects" />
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
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Updates</h2>
            <UpdateList updates={p.updates} />
          </RiseItem>
        </div>
        <div className="flex flex-col gap-6">
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Your AURIC team</h2>
            <TeamList team={p.team} />
          </RiseItem>
          <RiseItem className="rounded-[8px] border border-[var(--line)] bg-bg p-5 md:p-6">
            <h2 className="h3 mb-4">Milestones</h2>
            <MilestoneLine milestones={p.milestones} />
          </RiseItem>
        </div>
      </Stagger>
    </>
  );
}
