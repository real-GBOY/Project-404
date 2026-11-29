import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/surface";
import { api } from "@/lib/http";
import type { Overview } from "@/lib/types";

/**
 * Content analytics. No traffic provider is connected yet, so this screen shows only facts the
 * workspace itself knows (how much content exists in each state) and says plainly what is missing.
 */
export default function AnalyticsPage() {
  const q = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/mfm/dashboard") });
  const a = q.data?.articles;
  const rows: [string, number | undefined][] = [
    ["Live on the website", a?.live],
    ["Drafts", a?.drafts],
    ["Waiting for review", a?.awaitingReview],
    ["Approved, not yet published", a?.approved],
    ["Scheduled", a?.scheduled],
    ["Archived", a?.archived],
  ];
  const max = Math.max(1, ...rows.map(([, v]) => v ?? 0));
  return (
    <>
      <PageHeader eyebrow="Insights" title="Analytics" description="Content pipeline from the workspace. Traffic and engagement appear here once an analytics provider is connected." />
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-6">
          <h2 className="mb-5 font-display text-[15px] font-semibold">Articles by stage</h2>
          {q.isError ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : (
            <ul className="flex flex-col gap-4">
              {rows.map(([label, v]) => (
                <li key={label}>
                  <div className="mb-1.5 flex justify-between text-[13px]"><span className="text-body">{label}</span><span className="font-mono tabular-nums text-secondary">{v ?? "…"}</span></div>
                  {v === undefined ? <Skeleton className="h-2" /> : <div className="h-2 overflow-hidden rounded-full bg-surface-track"><div className="h-full rounded-full bg-primary" style={{ width: `${(v / max) * 100}%` }} /></div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="flex flex-col items-start gap-3 p-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-subtle text-muted"><BarChart3 className="h-5 w-5" /></span>
          <h2 className="font-display text-[15px] font-semibold">Traffic analytics not connected</h2>
          <p className="text-[13px] text-secondary">Page views, readers and top articles need an analytics provider (for example Cloudflare Web Analytics). Until one is connected, no traffic numbers are shown, so nothing here is estimated or invented.</p>
        </Card>
      </div>
    </>
  );
}
