import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, FileText, Plus, Search, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from "@/components/ui/surface";
import { formatDateTime, STATUS_LABEL, timeAgo } from "@/lib/format";
import { api } from "@/lib/http";
import { termName, useCategories, usePeople } from "@/lib/queries";
import { useSession } from "@/lib/session";
import type { ArticleListItem, Paged } from "@/lib/types";

type Preset = "all" | "review" | "scheduled" | "published";

const PRESETS: Record<Preset, { title: string; eyebrow: string; description: string; query: Record<string, string> }> = {
  all: { title: "Articles", eyebrow: "Content", description: "Every article in the workspace, newest edits first.", query: {} },
  review: { title: "Editorial review", eyebrow: "Publishing", description: "Articles waiting for a reviewer’s decision.", query: { status: "in_review" } },
  scheduled: { title: "Scheduled", eyebrow: "Publishing", description: "Approved articles queued to publish automatically.", query: { status: "scheduled" } },
  published: { title: "Published", eyebrow: "Publishing", description: "Everything that is live on the website right now.", query: { live: "true" } },
};

export default function ArticlesList({ preset }: { preset: Preset }) {
  const cfg = PRESETS[preset];
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const status = preset === "all" ? (params.get("status") ?? "") : cfg.query.status ?? "";
  const categoryId = params.get("category") ?? "";
  const page = Number(params.get("page") ?? 1);
  const who = usePeople(can("read", "organization"));
  const cats = useCategories();

  const list = useQuery({
    queryKey: ["articles", preset, status, categoryId, params.get("q"), page],
    queryFn: () => api<Paged<ArticleListItem>>("/mfm/articles", { query: { ...cfg.query, status: status || undefined, categoryId: categoryId || undefined, q: params.get("q") || undefined, page, pageSize: 20 } }),
    placeholderData: keepPreviousData,
  });

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        eyebrow={cfg.eyebrow}
        title={cfg.title}
        description={cfg.description}
        actions={
          can("create", "mfm_article") ? (
            <Button asChild>
              <Link to="/articles/new">
                <Plus className="h-4 w-4" /> New article
              </Link>
            </Button>
          ) : null
        }
      />
      <Card>
        <form
          className="flex flex-wrap items-center gap-3 border-b border-border-row px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            set("q", q.trim());
          }}
        >
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Search articles" placeholder="Search by title" className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {preset === "all" ? (
            <Select aria-label="Status" className="w-[190px]" value={status} onChange={(e) => set("status", e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          ) : null}
          <Select aria-label="Category" className="w-[190px]" value={categoryId} onChange={(e) => set("category", e.target.value)}>
            <option value="">All categories</option>
            {(cats.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {termName(c)}
              </option>
            ))}
          </Select>
        </form>

        {list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : !list.data ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title={params.get("q") || status || categoryId ? "No articles match" : preset === "review" ? "Nothing waiting for review" : preset === "scheduled" ? "Nothing scheduled" : preset === "published" ? "Nothing published yet" : "No articles yet"}
            description={params.get("q") || status || categoryId ? "Try a different search or filter." : preset === "all" ? "Write the first one; it stays a private draft until it is reviewed and published." : undefined}
            action={preset === "all" && can("create", "mfm_article") && !params.get("q") ? <Button asChild><Link to="/articles/new">New article</Link></Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border-row text-left text-[11.5px] uppercase tracking-wider text-muted">
                  <th className="px-5 py-2.5 font-medium">Title</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Author</th>
                  <th className="px-3 py-2.5 font-medium">Languages</th>
                  <th className="px-5 py-2.5 text-end font-medium">{preset === "scheduled" ? "Publishes" : preset === "published" ? "Published" : "Updated"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-row">
                {list.data.items.map((a) => (
                  <tr key={a.id} className="group hover:bg-surface-hover">
                    <td className="max-w-[420px] px-5 py-3">
                      <Link to={`/articles/${a.id}`} className="flex items-center gap-2 font-medium text-foreground group-hover:text-primary">
                        {a.featured ? <Star className="h-3.5 w-3.5 shrink-0 fill-current text-warning" aria-label="Featured" /> : null}
                        <span className="truncate">{a.titles.en || a.titles.ar || a.internalTitle}</span>
                      </Link>
                      {a.titles.ar && a.titles.en ? (
                        <div dir="rtl" lang="ar" className="truncate text-end text-[12.5px] text-muted">
                          {a.titles.ar}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={a.status} live={a.isLive} />
                    </td>
                    <td className="px-3 py-3 text-secondary">{who(a.authorId)}</td>
                    <td className="px-3 py-3">
                      <div className="flex gap-1">
                        {(["en", "ar"] as const).map((l) => (
                          <span key={l} className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] uppercase ${a.titles[l] ? "bg-primary-surface text-primary-deep" : "bg-surface-track text-faint line-through"}`}>
                            {l}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-end text-secondary">
                      {preset === "scheduled" ? formatDateTime(a.scheduledAt) : preset === "published" ? formatDateTime(a.publishedAt) : timeAgo(a.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && list.data.total > list.data.pageSize ? (
          <div className="flex items-center justify-between border-t border-border-row px-5 py-3 text-[12.5px] text-secondary">
            <span>
              {list.data.total} articles · page {page} of {pages}
            </span>
            <div className="flex gap-1">
              <Button variant="secondary" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => set("page", String(page - 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="secondary" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => set("page", String(page + 1))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </>
  );
}
