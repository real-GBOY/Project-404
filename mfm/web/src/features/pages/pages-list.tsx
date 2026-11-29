import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { LayoutTemplate, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Modal, useToast } from "@/components/ui/overlay";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from "@/components/ui/surface";
import { timeAgo } from "@/lib/format";
import { api, ApiError } from "@/lib/http";
import { useSession } from "@/lib/session";
import type { PageDetail, PageListItem } from "@/lib/types";

/** The pages the MFM brief names, offered as one-click starting points. */
const SUGGESTED = [
  { key: "home", en: "Home", ar: "الرئيسية" },
  { key: "about", en: "About MFM", ar: "عن إم إف إم" },
  { key: "services", en: "Services", ar: "الخدمات" },
  { key: "expertise", en: "Industries & Expertise", ar: "القطاعات والخبرات" },
  { key: "our-work", en: "Our Work", ar: "أعمالنا" },
  { key: "case-studies", en: "Case Studies", ar: "دراسات الحالة" },
  { key: "ecosystem", en: "Ecosystem", ar: "منظومتنا" },
  { key: "pr-circle", en: "PR Circle", ar: "بي آر سيركل" },
  { key: "gen-z-pulse", en: "Gen Z Pulse", ar: "نبض جيل زد" },
  { key: "team", en: "Team", ar: "الفريق" },
  { key: "contact", en: "Contact", ar: "تواصل معنا" },
];

export default function PagesList() {
  const { can } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const pages = useQuery({ queryKey: ["pages"], queryFn: () => api<PageListItem[]>("/mfm/pages") });
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [en, setEn] = useState("");
  const [ar, setAr] = useState("");
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (b: { key: string; en: string; ar: string }) =>
      api<PageDetail>("/mfm/pages", { method: "POST", body: { key: b.key, internalTitle: b.en || b.ar, locales: { ...(b.en ? { en: { title: b.en } } : {}), ...(b.ar ? { ar: { title: b.ar } } : {}) } } }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ["pages"] });
      toast({ tone: "success", title: "Page created" });
      navigate(`/pages/${p.id}`);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Couldn’t create the page."),
  });

  const existing = new Set((pages.data ?? []).map((p) => p.key));
  const suggestions = SUGGESTED.filter((s) => !existing.has(s.key));

  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="Pages"
        description="Website pages built from ready-made sections. The website’s design stays consistent; you manage the content."
        actions={can("create", "mfm_page") ? <Button onClick={() => { setError(null); setOpen(true); }}><Plus className="h-4 w-4" /> New page</Button> : null}
      />
      <Card>
        {pages.isError ? (
          <ErrorState error={pages.error} onRetry={() => void pages.refetch()} />
        ) : !pages.data ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : pages.data.length === 0 ? (
          <EmptyState icon={<LayoutTemplate className="h-5 w-5" />} title="No pages yet" description="Start with one of the suggested pages below, or create your own." />
        ) : (
          <ul className="divide-y divide-border-row">
            {pages.data.map((p) => (
              <li key={p.id}>
                <Link to={`/pages/${p.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-surface-hover">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-secondary"><LayoutTemplate className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{p.titles.en || p.titles.ar || p.internalTitle}</div>
                    <div className="font-mono text-[11.5px] text-muted">/{p.key === "home" ? "" : (p.slugs.en ?? p.key)}</div>
                  </div>
                  <span className="hidden text-[12px] text-muted sm:block">{timeAgo(p.updatedAt)}</span>
                  <StatusBadge status={p.status} live={p.isLive} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {can("create", "mfm_page") && pages.data && suggestions.length ? (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-[15px] font-semibold">Suggested pages</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {suggestions.map((s) => (
              <button key={s.key} disabled={create.isPending} onClick={() => create.mutate(s)} className="flex items-center justify-between rounded-card border border-dashed border-border-elevated bg-surface px-4 py-3.5 text-start transition-colors hover:border-primary hover:bg-primary-surface-pale disabled:opacity-60">
                <span>
                  <span className="block font-medium text-foreground">{s.en}</span>
                  <span lang="ar" dir="rtl" className="block text-[12.5px] text-muted">{s.ar}</span>
                </span>
                <Plus className="h-4 w-4 text-primary" />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="New page"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={create.isPending} disabled={!key || (!en && !ar)} onClick={() => create.mutate({ key, en, ar })}>Create page</Button></>}
      >
        <div className="flex flex-col gap-4">
          {error ? <p className="rounded-lg bg-danger-surface px-3 py-2 text-[13px] text-danger">{error}</p> : null}
          <Field label="English title">{(p) => <Input {...p} value={en} onChange={(e) => { setEn(e.target.value); if (!key) setKey(""); }} autoFocus />}</Field>
          <Field label="Arabic title">{(p) => <Input {...p} dir="rtl" lang="ar" value={ar} onChange={(e) => setAr(e.target.value)} />}</Field>
          <Field label="Page key" hint="A permanent internal name: lowercase letters, numbers and hyphens.">
            {(p) => <Input {...p} dir="ltr" value={key} placeholder={en ? en.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "e.g. careers"} onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} onFocus={() => !key && en && setKey(en.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""))} />}
          </Field>
        </div>
      </Modal>
    </>
  );
}
