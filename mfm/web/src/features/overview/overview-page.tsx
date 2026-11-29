import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowUpRight, BarChart3, CalendarClock, ClipboardCheck, FilePen, FileText, Globe2, LayoutTemplate, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from "@/components/ui/surface";
import { formatDateTime, timeAgo } from "@/lib/format";
import { api } from "@/lib/http";
import { usePeople } from "@/lib/queries";
import { useSession } from "@/lib/session";
import type { Overview } from "@/lib/types";
import { describeActivity } from "@/features/insights/activity-text";

function Stat({ label, value, icon, to, tone }: { label: string; value: number | undefined; icon: React.ReactNode; to: string; tone: string }) {
  return (
    <Link to={to} className="group rounded-card border border-border bg-surface p-5 transition-colors hover:border-primary-border hover:bg-primary-surface-pale">
      <div className="flex items-center justify-between">
        <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${tone} [&>svg]:h-4 [&>svg]:w-4`}>{icon}</span>
        <ArrowUpRight className="h-4 w-4 text-faint transition-colors group-hover:text-primary" />
      </div>
      <div className="mt-4 font-display text-[30px] font-semibold leading-none tabular-nums text-foreground">{value ?? <Skeleton className="h-7 w-10" />}</div>
      <div className="mt-1.5 text-[12.5px] text-secondary">{label}</div>
    </Link>
  );
}

export default function OverviewPage() {
  const { session, can } = useSession();
  const q = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/mfm/dashboard") });
  const who = usePeople(can("read", "organization"));
  const first = (session?.user?.displayName || "").split(" ")[0];
  const d = q.data;

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title={first ? `Good to see you, ${first}` : "Overview"}
        description="What’s moving through the workspace right now."
        actions={
          <>
            {can("create", "mfm_article") ? (
              <Button asChild>
                <Link to="/articles/new">
                  <Plus className="h-4 w-4" /> New article
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Live on the website" value={d?.articles.live} icon={<Globe2 />} to="/articles/published" tone="bg-success-surface text-success" />
            <Stat label="Drafts in progress" value={d?.articles.drafts} icon={<FilePen />} to="/articles?status=draft" tone="bg-neutral-tone-surface text-neutral-tone" />
            <Stat label="Waiting for review" value={d?.articles.awaitingReview} icon={<ClipboardCheck />} to="/articles/review" tone="bg-info-surface text-info" />
            <Stat label="Scheduled" value={d?.articles.scheduled} icon={<CalendarClock />} to="/articles/scheduled" tone="bg-[#efe8fb] text-[#5a3d99]" />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader title="Waiting for review" subtitle="Oldest first, so nothing waits too long." action={<Button asChild variant="ghost" size="sm"><Link to="/articles/review">Open queue</Link></Button>} />
                {!d ? (
                  <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
                ) : d.awaitingReview.length ? (
                  <ul className="divide-y divide-border-row">
                    {d.awaitingReview.map((a) => (
                      <li key={a.id}>
                        <Link to={`/articles/${a.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface-hover">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground">{a.title || a.internalTitle}</div>
                            <div className="text-[12px] text-muted">
                              {who(a.authorId)} · submitted {timeAgo(a.updatedAt)}
                            </div>
                          </div>
                          <StatusBadge status="in_review" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title="Nothing waiting" description="Articles submitted for review will appear here." />
                )}
              </Card>

              <Card>
                <CardHeader title="Recently edited" />
                {!d ? (
                  <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
                ) : d.recentArticles.length || d.recentPages.length ? (
                  <ul className="divide-y divide-border-row">
                    {[
                      ...d.recentArticles.map((a) => ({ id: a.id, title: a.internalTitle, href: `/articles/${a.id}`, status: a.status, live: a.isLive, at: a.updatedAt, kind: "Article" })),
                      ...d.recentPages.map((p) => ({ id: p.id, title: p.internalTitle, href: `/pages/${p.id}`, status: p.status, live: p.status === "published", at: p.updatedAt, kind: "Page" })),
                    ]
                      .sort((x, y) => +new Date(y.at) - +new Date(x.at))
                      .slice(0, 8)
                      .map((r) => (
                        <li key={r.id}>
                          <Link to={r.href} className="flex items-center gap-4 px-5 py-3 hover:bg-surface-hover">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-secondary">{r.kind === "Page" ? <LayoutTemplate className="h-4 w-4" /> : <FileText className="h-4 w-4" />}</span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13.5px] font-medium text-foreground">{r.title}</div>
                              <div className="text-[12px] text-muted">
                                {r.kind} · {timeAgo(r.at)}
                              </div>
                            </div>
                            <StatusBadge status={r.status} live={r.live} />
                          </Link>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <EmptyState icon={<FileText className="h-5 w-5" />} title="No content yet" description="Start with an article or a page." />
                )}
              </Card>
            </div>

            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader title="Coming up" subtitle="Scheduled to go live" />
                {!d ? (
                  <div className="space-y-3 p-5">{[0, 1].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
                ) : d.upcoming.length ? (
                  <ul className="divide-y divide-border-row">
                    {d.upcoming.map((u) => (
                      <li key={u.id}>
                        <Link to={u.kind === "page" ? `/pages/${u.id}` : `/articles/${u.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-hover">
                          <span className="truncate text-[13.5px] font-medium">{u.internalTitle}</span>
                          <span className="shrink-0 font-mono text-[11.5px] text-secondary">{formatDateTime(u.scheduledAt)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Nothing scheduled" />
                )}
              </Card>

              <Card>
                <CardHeader title="Content performance" />
                <div className="flex items-start gap-3 px-5 py-5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-muted">
                    <BarChart3 className="h-4 w-4" />
                  </span>
                  <p className="text-[13px] text-secondary">{d?.analytics.note ?? "Checking analytics…"}</p>
                </div>
              </Card>

              {can("read", "mfm_analytics") ? (
                <Card>
                  <CardHeader title="Recent activity" action={<Button asChild variant="ghost" size="sm"><Link to="/activity">All activity</Link></Button>} />
                  {!d ? null : d.activity.length ? (
                    <ul className="px-5 py-3">
                      {d.activity.slice(0, 8).map((e) => (
                        <li key={e.id} className="flex gap-3 py-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                          <div className="min-w-0 text-[12.5px]">
                            <span className="text-body">{describeActivity(e, who)}</span>
                            <span className="ms-1.5 text-muted">{timeAgo(e.at)}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState title="No activity yet" />
                  )}
                </Card>
              ) : null}
            </div>
          </div>
        </>
      )}
    </>
  );
}
