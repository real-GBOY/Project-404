import { useMemo, useState } from 'react';
import { Progress, PageHead, Empty } from '../../components/ui';
import { ErrorNote, Loading, StatusPill, shortDate, useLoad } from '../kit';
import { useInternal } from '../context';

type Row = {
  id: string; clientOrganizationId: string; clientName: string; projectId: string; projectName: string;
  status: string; progressPct: number; dueOn: string | null; openRequests: number; awaitingReview: number;
};

/** Every project across every client, summarised in AURIC's own organization. */
export default function Directory() {
  const { enter } = useInternal();
  const { data, error, loading, reload } = useLoad<Row[]>('/workspace/directory');
  const [client, setClient] = useState('all');
  const [status, setStatus] = useState('all');

  const rows = useMemo(() => (data ?? []).filter((r) => (client === 'all' || r.clientOrganizationId === client) && (status === 'all' || r.status === status)), [data, client, status]);
  const clients = useMemo(() => [...new Map((data ?? []).map((r) => [r.clientOrganizationId, r.clientName])).entries()], [data]);
  const totals = useMemo(
    () => ({
      projects: rows.length,
      open: rows.reduce((n, r) => n + r.openRequests, 0),
      review: rows.reduce((n, r) => n + r.awaitingReview, 0),
    }),
    [rows],
  );

  return (
    <>
      <PageHead eyebrow="Directory" title="Every client project, one view." />
      {loading && !data ? <Loading what="Loading projects" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : (
        <>
          <div className="mb-6 grid grid-cols-3 gap-px overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--line)]">
            {[['Projects', totals.projects], ['Open requests', totals.open], ['Awaiting client review', totals.review]].map(([l, v]) => (
              <div key={l} className="bg-ink p-5"><div className="lab">{l}</div><div className="mt-2 font-display text-[34px] font-bold leading-none tracking-[-0.04em]">{v}</div></div>
            ))}
          </div>
          <div className="mb-5 flex flex-wrap gap-3">
            <select className="field !min-h-[40px] w-auto" aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="all">All clients</option>
              {clients.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <select className="field !min-h-[40px] w-auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">Any status</option>
              {['on-track', 'in-review', 'waiting', 'complete'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {rows.length === 0 ? <Empty>No projects yet. Create a client, then a project inside it.</Empty> : (
            <div className="panel overflow-hidden">
              <table className="w-full text-left text-[14px]">
                <thead><tr className="lab border-b border-[var(--line)] !text-[10px]">
                  <th className="px-5 py-3">Project</th><th className="px-3 py-3">Status</th><th className="hidden px-3 py-3 md:table-cell">Progress</th><th className="hidden px-3 py-3 md:table-cell">Due</th><th className="px-3 py-3">Open</th><th className="px-5 py-3">Review</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="cursor-pointer border-b border-[var(--line)] transition-colors hover:bg-surface" onClick={() => void enter(r.clientOrganizationId, `#/work/projects/${r.projectId}`)}>
                      <td className="px-5 py-4"><div className="font-medium">{r.projectName}</div><div className="text-[12.5px] text-muted">{r.clientName}</div></td>
                      <td className="px-3 py-4"><StatusPill value={r.status} /></td>
                      <td className="hidden w-[180px] px-3 py-4 md:table-cell"><Progress value={r.progressPct} /><span className="text-[12px] text-muted">{r.progressPct}%</span></td>
                      <td className="hidden px-3 py-4 md:table-cell">{shortDate(r.dueOn)}</td>
                      <td className="px-3 py-4">{r.openRequests}</td>
                      <td className="px-5 py-4">{r.awaitingReview}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
