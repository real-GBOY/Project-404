import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Activity } from "lucide-react";
import { Select } from "@/components/ui/form";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/surface";
import { formatDateTime } from "@/lib/format";
import { api } from "@/lib/http";
import { usePeople } from "@/lib/queries";
import { useSession } from "@/lib/session";
import type { ActivityEntry } from "@/lib/types";
import { activityHref, describeActivity } from "./activity-text";

export default function ActivityPage() {
  const { can } = useSession();
  const who = usePeople(can("read", "organization"));
  const [type, setType] = useState("");
  const q = useQuery({ queryKey: ["activity", type], queryFn: () => api<ActivityEntry[]>("/mfm/activity", { query: { resourceType: type || undefined, limit: 100 } }) });
  return (
    <>
      <PageHeader eyebrow="Insights" title="Activity Log" description="Every change in the workspace, from the tamper-proof audit trail." actions={
        <Select aria-label="Filter activity" className="w-[200px]" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Everything</option>
          <option value="mfm_article">Articles</option>
          <option value="mfm_page">Pages</option>
          <option value="mfm_media">Media</option>
          <option value="mfm_category">Categories</option>
          <option value="mfm_tag">Tags</option>
          <option value="mfm_settings">Settings</option>
        </Select>
      } />
      <Card>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : q.data.length === 0 ? (
          <EmptyState icon={<Activity className="h-5 w-5" />} title="No activity yet" />
        ) : (
          <ul className="divide-y divide-border-row">
            {q.data.map((e) => {
              const href = activityHref(e);
              const text = describeActivity(e, who);
              const note = typeof e.metadata?.note === "string" ? (e.metadata.note as string) : null;
              return (
                <li key={e.id} className="flex items-start gap-4 px-5 py-3">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    {href ? <Link to={href} className="text-body hover:text-primary">{text}</Link> : <span className="text-body">{text}</span>}
                    {note ? <p className="mt-1 text-[12.5px] text-secondary">“{note}”</p> : null}
                  </div>
                  <span className="shrink-0 font-mono text-[11.5px] text-muted">{formatDateTime(e.at)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
