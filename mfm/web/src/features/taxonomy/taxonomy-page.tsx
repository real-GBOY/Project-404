import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderTree, Pencil, Plus, Tags as TagsIcon, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/surface";
import { api, ApiError } from "@/lib/http";
import { useCategories, useTags } from "@/lib/queries";
import { useSession } from "@/lib/session";
import type { Category, Tag } from "@/lib/types";

type Kind = "category" | "tag";
interface Draft {
  id?: string;
  enName: string;
  enSlug: string;
  arName: string;
  arSlug: string;
  enDesc: string;
  arDesc: string;
}

function TermEditor({ kind, draft, onClose }: { kind: Kind; draft: Draft; onClose: () => void }) {
  const [d, setD] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const base = kind === "category" ? "/mfm/categories" : "/mfm/tags";
  const save = useMutation({
    mutationFn: () => {
      const loc = (name: string, slug: string, desc: string) => (name.trim() ? { name: name.trim(), ...(slug.trim() ? { slug: slug.trim() } : {}), ...(kind === "category" && desc.trim() ? { description: desc.trim() } : {}) } : undefined);
      const locales = { ...(loc(d.enName, d.enSlug, d.enDesc) ? { en: loc(d.enName, d.enSlug, d.enDesc) } : {}), ...(loc(d.arName, d.arSlug, d.arDesc) ? { ar: loc(d.arName, d.arSlug, d.arDesc) } : {}) };
      return api(d.id ? `${base}/${d.id}` : base, { method: d.id ? "PATCH" : "POST", body: { locales } });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [kind === "category" ? "categories" : "tags"] });
      toast({ tone: "success", title: d.id ? "Saved" : `${kind === "category" ? "Category" : "Tag"} created` });
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Couldn’t save."),
  });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`${d.id ? "Edit" : "New"} ${kind}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!d.enName.trim() && !d.arName.trim()} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="flex flex-col gap-4">
        {error ? <p className="rounded-lg bg-danger-surface px-3 py-2 text-[13px] text-danger">{error}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="English name">{(p) => <Input {...p} value={d.enName} onChange={(e) => setD({ ...d, enName: e.target.value })} autoFocus />}</Field>
          <Field label="English slug" hint="Generated if empty.">{(p) => <Input {...p} dir="ltr" value={d.enSlug} onChange={(e) => setD({ ...d, enSlug: e.target.value })} />}</Field>
          <Field label="Arabic name">{(p) => <Input {...p} dir="rtl" lang="ar" value={d.arName} onChange={(e) => setD({ ...d, arName: e.target.value })} />}</Field>
          <Field label="Arabic slug" hint="Generated if empty.">{(p) => <Input {...p} dir="rtl" lang="ar" value={d.arSlug} onChange={(e) => setD({ ...d, arSlug: e.target.value })} />}</Field>
        </div>
        {kind === "category" ? (
          <>
            <Field label="English description">{(p) => <Textarea {...p} value={d.enDesc} maxLength={500} onChange={(e) => setD({ ...d, enDesc: e.target.value })} className="min-h-[64px]" />}</Field>
            <Field label="Arabic description">{(p) => <Textarea {...p} dir="rtl" lang="ar" value={d.arDesc} maxLength={500} onChange={(e) => setD({ ...d, arDesc: e.target.value })} className="min-h-[64px]" />}</Field>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function TermsPage({ kind }: { kind: Kind }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const cats = useCategories();
  const tags = useTags();
  const q = kind === "category" ? cats : tags;
  const items = (q.data ?? []) as (Category | Tag)[];
  const [editing, setEditing] = useState<Draft | null>(null);
  const manage = can("manage", "mfm_taxonomy");
  const label = kind === "category" ? "Categories" : "Tags";

  const del = async (t: Category | Tag) => {
    if (!(await confirm({ title: `Delete “${t.locales.en?.name ?? t.locales.ar?.name}”?`, body: kind === "tag" ? "It is removed from every article that uses it." : "Only unused categories can be deleted.", confirm: "Delete", danger: true }))) return;
    try {
      await api(`/mfm/${kind === "category" ? "categories" : "tags"}/${t.id}`, { method: "DELETE" });
      void qc.invalidateQueries({ queryKey: [kind === "category" ? "categories" : "tags"] });
      toast({ tone: "success", title: "Deleted" });
    } catch (e) {
      toast({ tone: "error", title: "Couldn’t delete", body: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <>
      <PageHeader eyebrow="Content" title={label} description={kind === "category" ? "Sections of the blog, in both languages. Each article belongs to at most one." : "Topics that cut across categories. An article can have many."} actions={manage ? <Button onClick={() => setEditing({ enName: "", enSlug: "", arName: "", arSlug: "", enDesc: "", arDesc: "" })}><Plus className="h-4 w-4" /> New {kind}</Button> : null} />
      <Card>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-11" />)}</div>
        ) : items.length === 0 ? (
          <EmptyState icon={kind === "category" ? <FolderTree className="h-5 w-5" /> : <TagsIcon className="h-5 w-5" />} title={`No ${label.toLowerCase()} yet`} />
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-border-row text-left text-[11.5px] uppercase tracking-wider text-muted">
                <th className="px-5 py-2.5 font-medium">English</th>
                <th className="px-3 py-2.5 text-end font-medium">العربية</th>
                <th className="px-3 py-2.5 font-medium">Articles</th>
                <th className="w-24 px-5 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-row">
              {items.map((t) => (
                <tr key={t.id} className="hover:bg-surface-hover">
                  <td className="px-5 py-3">
                    <div className="font-medium text-foreground">{t.locales.en?.name ?? "—"}</div>
                    <div className="font-mono text-[11.5px] text-muted">{t.locales.en?.slug}</div>
                  </td>
                  <td className="px-3 py-3 text-end" dir="rtl" lang="ar">
                    <div className="font-medium">{t.locales.ar?.name ?? "—"}</div>
                    <div className="text-[11.5px] text-muted">{t.locales.ar?.slug}</div>
                  </td>
                  <td className="px-3 py-3 tabular-nums text-secondary">{t.articleCount}</td>
                  <td className="px-5 py-3 text-end">
                    {manage ? (
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit" onClick={() => setEditing({ id: t.id, enName: t.locales.en?.name ?? "", enSlug: t.locales.en?.slug ?? "", arName: t.locales.ar?.name ?? "", arSlug: t.locales.ar?.slug ?? "", enDesc: t.locales.en?.description ?? "", arDesc: t.locales.ar?.description ?? "" })}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-danger" aria-label="Delete" onClick={() => void del(t)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {editing ? <TermEditor kind={kind} draft={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

export const CategoriesPage = () => <TermsPage kind="category" />;
export const TagsPage = () => <TermsPage kind="tag" />;
