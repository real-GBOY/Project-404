import { Empty, PageHead, Progress } from '../../components/ui';
import { RiseItem, Stagger } from '../../components/motion/Motion';
import { ErrorNote, Loading, Panel, StatusPill, ago, overdue, shortDate, useLoad } from '../kit';
import { useInternal } from '../context';
import { useAuth } from '../../lib/auth';
import { REQUEST_STATUS_LABEL, STATUS_LABEL, TASK_STATUS_LABEL, type InternalDashboard } from '../../lib/types';

/** A project manager's or team member's dashboard: their projects, their tasks, what waits for their review. */
export default function Dashboard() {
  const { ctx } = useInternal();
  const { session } = useAuth();
  const { data, error, loading, reload } = useLoad<InternalDashboard>('/workspace/dashboard');
  const first = (session?.user.displayName ?? '').split(' ')[0];
  const manager = ctx.role === 'manager';

  if (loading && !data) return <Loading what="Loading your dashboard" />;
  if (error || !data) return <ErrorNote message={error ?? 'Could not load your dashboard.'} retry={reload} />;

  const late = data.myTasks.filter((t) => overdue(t.dueOn)).length;
  return (
    <>
      <PageHead eyebrow={manager ? 'Project manager' : 'AURIC team'} title={<>Hello{first ? `, ${first}` : ''}<span className="text-gold">.</span></>} />
      <Stagger className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4" step={0.05}>
        {[
          ['My projects', data.projects.length],
          ['My open tasks', data.myTasks.length],
          [manager ? 'Waiting for my review' : 'Late tasks', manager ? data.awaitingReview.length : late],
          [manager ? 'Open client requests' : 'In revision', manager ? data.openRequests.length : data.myTasks.filter((t) => t.status === 'revision_needed').length],
        ].map(([k, v]) => (
          <RiseItem key={k as string} className="rounded-[8px] border border-[var(--line)] bg-bg p-5">
            <div className="lab !text-[10px]">{k}</div>
            <div className="mt-2 font-display text-[30px] font-bold leading-none">{v}</div>
          </RiseItem>
        ))}
      </Stagger>

      <div className="grid gap-6 xl:grid-cols-2">
        {manager && (
          <Panel title="Waiting for your review" aside={<a className="lab hover:!text-gold" href="#/tasks">All tasks</a>}>
            {data.awaitingReview.length === 0 ? <p className="copy !text-[14px]">Nothing to review.</p> : (
              <ul>{data.awaitingReview.map((t) => (
                <li key={t.id} className="border-b border-[var(--line)] last:border-0"><a href={`#/tasks/${t.id}`} className="flex items-center gap-3 py-3 hover:text-gold">
                  <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{t.title}</span><span className="block truncate text-[12.5px] text-muted">{t.projectName} · {t.assigneeName ?? 'Unassigned'}</span></span>
                  <StatusPill value="in_review" text="Review" />
                </a></li>
              ))}</ul>
            )}
          </Panel>
        )}
        <Panel title="My tasks" aside={<a className="lab hover:!text-gold" href="#/tasks">{manager ? 'All tasks' : 'All my tasks'}</a>}>
          {data.myTasks.length === 0 ? <p className="copy !text-[14px]">No open tasks assigned to you.</p> : (
            <ul>{data.myTasks.map((t) => (
              <li key={t.id} className="border-b border-[var(--line)] last:border-0"><a href={`#/tasks/${t.id}`} className="flex items-center gap-3 py-3 hover:text-gold">
                <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{t.title}</span><span className="block truncate text-[12.5px] text-muted">{t.projectName}{t.dueOn && <> · <span className={overdue(t.dueOn) ? 'text-[#f08a6c]' : ''}>due {shortDate(t.dueOn)}</span></>}</span></span>
                <StatusPill value={t.status} text={TASK_STATUS_LABEL[t.status]} />
              </a></li>
            ))}</ul>
          )}
        </Panel>
        <Panel title="My projects" aside={<a className="lab hover:!text-gold" href="#/projects">All</a>}>
          {data.projects.length === 0 ? <Empty>{manager ? 'No projects assigned to you yet. An administrator assigns them.' : 'You are not on a project yet.'}</Empty> : (
            <ul>{data.projects.map((p) => (
              <li key={p.id} className="border-b border-[var(--line)] last:border-0"><a href={`#/projects/${p.id}`} className="flex flex-col gap-2 py-3 hover:text-gold">
                <span className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate text-[14.5px]">{p.name}</span><span className="text-[12.5px] text-muted">{STATUS_LABEL[p.status]}{p.dueOn ? ` · ${shortDate(p.dueOn)}` : ''}</span><span className="w-10 text-right font-display text-[14px] font-bold text-gold">{p.progressPct}%</span></span>
                <Progress value={p.progressPct} />
              </a></li>
            ))}</ul>
          )}
        </Panel>
        {manager && (
          <Panel title="Client requests" aside={<a className="lab hover:!text-gold" href="#/requests">All</a>}>
            {data.openRequests.length === 0 ? <p className="copy !text-[14px]">No open requests.</p> : (
              <ul>{data.openRequests.map((r) => (
                <li key={r.id} className="border-b border-[var(--line)] last:border-0"><a href={`#/requests/${r.id}`} className="flex items-center gap-3 py-3 hover:text-gold">
                  <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{r.title}</span><span className="block text-[12.5px] text-muted">{ago(r.createdAt)}</span></span>
                  <StatusPill value={r.status} text={REQUEST_STATUS_LABEL[r.status]} />
                </a></li>
              ))}</ul>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}
