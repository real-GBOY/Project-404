import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useParams } from "react-router-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { Card, ErrorState, Spinner, StatusBadge } from "@/components/ui/surface";
import { MediaField } from "@/components/media-picker";
import { RichEditor } from "@/components/rich-editor";
import { cn, formatDateTime, stableStringify, timeAgo, toLocalInput } from "@/lib/format";
import { api, ApiError } from "@/lib/http";
import { useSession } from "@/lib/session";
import type { ArticleListItem, Locale, PageDetail, PageSection, Paged, RichDoc } from "@/lib/types";
import { cleanContent, SECTION_SPECS, type FieldSpec } from "./section-specs";

type Meta = PageDetail["content"]["locales"];
const EMPTY_DOC: RichDoc = { type: "doc", content: [] };
const ACTION_LABEL = { publish: "Publish", schedule: "Schedule", unschedule: "Unschedule", unpublish: "Take off website", archive: "Archive", restore: "Restore" } as const;

export default function PageEditor() {
  const { id } = useParams();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ["page", id], queryFn: () => api<PageDetail>(`/mfm/pages/${id}`) });
  const [lang, setLang] = useState<Locale>("en");
  const [sections, setSections] = useState<PageSection[]>([]);
  const [meta, setMeta] = useState<Meta>({});
  const [title, setTitle] = useState("");
  const [base, setBase] = useState("");
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const [error, setError] = useState<{ message: string; lines?: string[] } | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState(toLocalInput(new Date(Date.now() + 24 * 3600_000)));

  const snap = (s: PageSection[], m: Meta, t: string) => stableStringify({ s, m, t });
  useEffect(() => {
    if (!q.data) return;
    const s = q.data.content.sections.map(({ type, visible, variant, content }) => ({ type, visible, variant, content }));
    setSections(s);
    setMeta(q.data.content.locales);
    setTitle(q.data.internalTitle);
    setBase(snap(s, q.data.content.locales, q.data.internalTitle));
  }, [q.data]);

  const dirty = !!q.data && snap(sections, meta, title) !== base;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state === "blocked") void confirm({ title: "Leave without saving?", body: "Your changes to this page will be lost.", confirm: "Leave", danger: true }).then((ok) => (ok ? blocker.proceed() : blocker.reset()));
  }, [blocker, confirm]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => dirty && e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const fail = (e: unknown) => {
    const det = e instanceof ApiError ? (e.details as { problems?: string[]; issues?: { path: string; message: string }[]; section?: number } | undefined) : undefined;
    const lines = det?.problems ?? det?.issues?.map((i) => `${det.section !== undefined ? `Section ${det.section + 1}: ` : ""}${i.path} – ${i.message}`);
    setError({ message: e instanceof Error ? e.message : "Something went wrong.", lines });
  };

  const save = useMutation({
    mutationFn: async () => {
      const d = q.data!;
      const seo = can("manage", "mfm_seo");
      const locales: Record<string, unknown> = {};
      for (const l of ["en", "ar"] as const) {
        const m = meta[l];
        if (!m?.title.trim()) continue;
        locales[l] = { title: m.title, ...(d.key !== "home" && m.slug ? { slug: m.slug } : {}), ...(seo ? { seoTitle: m.seoTitle || null, seoDescription: m.seoDescription || null, ogTitle: m.ogTitle || null, ogDescription: m.ogDescription || null, ogMediaId: m.ogMediaId, canonicalUrl: m.canonicalUrl || null, robots: m.robots } : {}) };
      }
      const removeLocales = (["en", "ar"] as const).filter((l) => d.content.locales[l] && !locales[l]);
      await api(`/mfm/pages/${id}`, { method: "PATCH", body: { internalTitle: title, locales, ...(removeLocales.length ? { removeLocales } : {}) } });
      return api<PageDetail>(`/mfm/pages/${id}/sections`, { method: "PUT", body: { sections: sections.map((s) => ({ type: s.type, visible: s.visible, variant: s.variant || "default", content: cleanContent(s.type, s.content) })) } });
    },
    onSuccess: (res) => {
      setError(null);
      qc.setQueryData(["page", id], res);
      void qc.invalidateQueries({ queryKey: ["pages"] });
      toast({ tone: "success", title: "Page saved" });
    },
    onError: fail,
  });

  const act = useMutation({
    mutationFn: ({ action, body }: { action: keyof typeof ACTION_LABEL; body?: object }) => api<PageDetail>(`/mfm/pages/${id}/${action}`, { method: "POST", body: body ?? {} }),
    onSuccess: (res, v) => {
      setError(null);
      setScheduling(false);
      qc.setQueryData(["page", id], res);
      void qc.invalidateQueries({ queryKey: ["pages"] });
      toast({ tone: "success", title: `${ACTION_LABEL[v.action]}: done` });
    },
    onError: fail,
  });

  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Card>;
  if (!q.data) return <Spinner label="Opening the page" />;
  const d = q.data;
  const editable = d.canEdit;
  const M = meta[lang];
  const setM = (patch: Partial<NonNullable<Meta["en"]>>) =>
    setMeta((m) => ({ ...m, [lang]: { title: "", slug: "", seoTitle: null, seoDescription: null, ogTitle: null, ogDescription: null, ogMediaId: null, canonicalUrl: null, robots: "index,follow", ...(m[lang] ?? {}), ...patch } }));
  const rtl = lang === "ar";

  const run = async (action: keyof typeof ACTION_LABEL) => {
    if (dirty) return toast({ tone: "info", title: "Save your changes first" });
    if (action === "schedule") return setScheduling(true);
    if ((action === "unpublish" || action === "archive") && !(await confirm({ title: action === "archive" ? "Archive this page?" : "Take this page off the website?", confirm: ACTION_LABEL[action], danger: true }))) return;
    if (action === "publish" && !(await confirm({ title: "Publish this page?", body: "This version replaces what visitors see now.", confirm: "Publish" }))) return;
    act.mutate({ action });
  };

  const move = (i: number, by: number) => setSections((s) => { const n = [...s]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x!); return n; });

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link to="/pages" className="mb-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-secondary hover:text-primary"><ArrowLeft className="h-3.5 w-3.5" /> Pages</Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-[22px] font-semibold tracking-[-0.01em]">{meta.en?.title || meta.ar?.title || d.internalTitle}</h1>
            <StatusBadge status={d.status} live={d.isLive} />
          </div>
          <p className="mt-1 font-mono text-[12px] text-muted">
            /{d.key === "home" ? "" : (meta.en?.slug ?? d.key)} · edited {timeAgo(d.updatedAt)}
            {dirty ? <span className="ms-2 font-sans font-medium text-warning">· Unsaved changes</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable ? <Button variant={dirty ? "primary" : "secondary"} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save</Button> : null}
          {d.availableActions.map((a) => (
            <Button key={a} variant={a === "publish" ? "primary" : a === "archive" || a === "unpublish" ? "danger-ghost" : "secondary"} loading={act.isPending && act.variables?.action === a} onClick={() => void run(a)}>
              {ACTION_LABEL[a]}
            </Button>
          ))}
        </div>
      </div>

      {d.isLive && d.hasUnpublishedChanges ? (
        <div className="mb-5 flex gap-3 rounded-lg border border-info-border bg-info-surface px-4 py-3 text-[13px] text-info"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Visitors still see the last published version. Publish to put these changes live.</div>
      ) : null}
      {d.status === "scheduled" ? <div className="mb-5 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-[13px] text-secondary">Scheduled for {formatDateTime(d.scheduledAt)}. Unschedule to edit.</div> : null}
      {error ? (
        <div role="alert" className="mb-5 rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-[13px] text-danger">
          <div className="font-medium">{error.message}</div>
          {error.lines?.length ? <ul className="mt-1.5 list-disc ps-5">{error.lines.slice(0, 12).map((l) => <li key={l}>{l}</li>)}</ul> : null}
        </div>
      ) : null}

      <div className="mb-4 inline-flex rounded-lg border border-border bg-surface p-1" role="tablist" aria-label="Language">
        {(["en", "ar"] as const).map((l) => (
          <button key={l} role="tab" aria-selected={lang === l} onClick={() => setLang(l)} className={cn("h-8 rounded-md px-3.5 text-[12.5px] font-medium", lang === l ? "bg-primary text-white" : "text-secondary hover:text-foreground")}>
            {l === "en" ? "English" : "العربية"}
            {!meta[l] ? " +" : ""}
          </button>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3">
          {sections.length === 0 ? (
            <Card className="px-6 py-14 text-center">
              <p className="font-display text-[15px] font-semibold">This page has no sections yet</p>
              <p className="mt-1.5 text-[13px] text-secondary">Add a hero to open the page, then build it up section by section.</p>
            </Card>
          ) : null}
          {sections.map((s, i) => {
            const spec = SECTION_SPECS[s.type];
            const open = openIdx === i;
            const loc = (s.content[lang] ?? {}) as Record<string, unknown>;
            const label = (loc.title as string) || (loc.heading as string) || spec?.description;
            return (
              <Card key={i} className={cn(!s.visible && "opacity-70")}>
                <div className="flex items-center gap-2 px-4 py-3">
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-start" onClick={() => setOpenIdx(open ? null : i)} aria-expanded={open}>
                    <span className="font-mono text-[11px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium text-foreground">{spec?.label ?? s.type}</span>
                      <span className="block truncate text-[12px] text-muted" dir={rtl ? "rtl" : undefined}>{label}</span>
                    </span>
                    <ChevronDown className={cn("ms-auto h-4 w-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
                  </button>
                  {editable ? (
                    <div className="flex items-center">
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={s.visible ? "Hide section" : "Show section"} onClick={() => setSections((x) => x.map((y, j) => (j === i ? { ...y, visible: !y.visible } : y)))}>{s.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-danger" aria-label="Remove section" onClick={async () => { if (await confirm({ title: `Remove the ${spec?.label ?? s.type} section?`, confirm: "Remove", danger: true })) setSections((x) => x.filter((_, j) => j !== i)); }}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  ) : null}
                </div>
                {open && spec ? (
                  <div className="border-t border-border-row px-5 py-5">
                    <SectionForm section={s} lang={lang} editable={editable} onChange={(content) => setSections((x) => x.map((y, j) => (j === i ? { ...y, content } : y)))} />
                  </div>
                ) : null}
              </Card>
            );
          })}
          {editable ? (
            <Menu.Root>
              <Menu.Trigger asChild>
                <Button variant="secondary" className="self-start"><Plus className="h-4 w-4" /> Add section</Button>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content align="start" sideOffset={6} className="z-50 max-h-[60vh] w-[320px] overflow-y-auto rounded-lg border border-border bg-surface p-1.5 shadow-[var(--shadow-pop)]">
                  {Object.entries(SECTION_SPECS).map(([type, spec]) => (
                    <Menu.Item key={type} onSelect={() => { setSections((x) => [...x, { type, visible: true, variant: "default", content: { config: {} } }]); setOpenIdx(sections.length); }} className="cursor-pointer rounded-md px-3 py-2 outline-none data-[highlighted]:bg-surface-hover">
                      <div className="text-[13px] font-medium">{spec.label}</div>
                      <div className="text-[12px] text-muted">{spec.description}</div>
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          ) : null}
        </div>

        <aside className="flex flex-col gap-4">
          <Card className="flex flex-col gap-4 p-4">
            <Field label="Internal title">{(p) => <Input {...p} value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} />}</Field>
            {M ? (
              <div className="flex flex-col gap-4" dir={rtl ? "rtl" : "ltr"} lang={lang}>
                <Field label={rtl ? "Page title (Arabic)" : "Page title"}>{(p) => <Input {...p} value={M.title} disabled={!editable} onChange={(e) => setM({ title: e.target.value })} />}</Field>
                {d.key !== "home" ? <Field label="URL slug">{(p) => <Input {...p} dir="ltr" value={M.slug} disabled={!editable} onChange={(e) => setM({ slug: e.target.value })} />}</Field> : null}
                <Field label="Search title" counter={{ value: (M.seoTitle ?? "").length, max: 70, ideal: [30, 60] }}>{(p) => <Input {...p} value={M.seoTitle ?? ""} maxLength={70} disabled={!editable || !can("manage", "mfm_seo")} onChange={(e) => setM({ seoTitle: e.target.value })} />}</Field>
                <Field label="Meta description" counter={{ value: (M.seoDescription ?? "").length, max: 170, ideal: [70, 160] }}>{(p) => <Textarea {...p} value={M.seoDescription ?? ""} maxLength={170} disabled={!editable || !can("manage", "mfm_seo")} onChange={(e) => setM({ seoDescription: e.target.value })} />}</Field>
                <div>
                  <div className="mb-1.5 text-[12.5px] font-medium text-body">Share image</div>
                  <MediaField value={M.ogMediaId} disabled={!editable || !can("manage", "mfm_seo")} onChange={(v) => setM({ ogMediaId: v })} />
                </div>
                {!M.seoDescription ? <p className="flex gap-1.5 text-[12px] text-warning"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />No meta description yet.</p> : null}
              </div>
            ) : editable ? (
              <Button variant="secondary" onClick={() => setM({ title: "" })}><Plus className="h-4 w-4" /> Add {rtl ? "Arabic" : "English"} version</Button>
            ) : (
              <p className="text-[12.5px] text-muted">No {rtl ? "Arabic" : "English"} version.</p>
            )}
          </Card>
        </aside>
      </div>

      <Modal open={scheduling} onOpenChange={setScheduling} title="Schedule this page" description="It goes live automatically at this time." footer={<><Button variant="secondary" onClick={() => setScheduling(false)}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate({ action: "schedule", body: { scheduledAt: new Date(when).toISOString() } })}>Schedule</Button></>}>
        <Field label="Publish on" hint="Your local time.">{(p) => <Input {...p} type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} />}</Field>
      </Modal>
    </div>
  );
}

function FieldInput({ spec, value, onChange, editable, rtl }: { spec: FieldSpec; value: unknown; onChange: (v: unknown) => void; editable: boolean; rtl: boolean }) {
  switch (spec.kind) {
    case "media":
      return <div><div className="mb-1.5 text-[12.5px] font-medium text-body">{spec.label}{spec.required ? " *" : ""}</div><MediaField value={(value as string) ?? null} disabled={!editable} onChange={onChange} /></div>;
    case "rich":
      return <div><div className="mb-1.5 text-[12.5px] font-medium text-body">{spec.label}{spec.required ? " *" : ""}</div><RichEditor value={(value as RichDoc) ?? EMPTY_DOC} onChange={onChange} dir={rtl ? "rtl" : "ltr"} editable={editable} /></div>;
    case "side":
      return <Field label={spec.label}>{(p) => <Select {...p} value={(value as string) ?? "start"} disabled={!editable} onChange={(e) => onChange(e.target.value)}><option value="start">Image first</option><option value="end">Image second</option></Select>}</Field>;
    case "cta": {
      const v = (value as { label?: string; href?: string }) ?? {};
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Button label">{(p) => <Input {...p} value={v.label ?? ""} disabled={!editable} onChange={(e) => onChange({ ...v, label: e.target.value })} />}</Field>
          <Field label="Button link">{(p) => <Input {...p} dir="ltr" value={v.href ?? ""} placeholder="/contact" disabled={!editable} onChange={(e) => onChange({ ...v, href: e.target.value })} />}</Field>
        </div>
      );
    }
    case "articles":
      return <ArticlePicker value={(value as string[]) ?? []} onChange={onChange} editable={editable} />;
    case "textarea":
      return <Field label={`${spec.label}${spec.required ? " *" : ""}`} counter={spec.max ? { value: ((value as string) ?? "").length, max: spec.max } : undefined} hint={spec.hint}>{(p) => <Textarea {...p} value={(value as string) ?? ""} maxLength={spec.max} disabled={!editable} onChange={(e) => onChange(e.target.value)} />}</Field>;
    default:
      return <Field label={`${spec.label}${spec.required ? " *" : ""}`} hint={spec.hint}>{(p) => <Input {...p} type={spec.kind === "email" ? "email" : "text"} dir={spec.kind === "href" || spec.kind === "email" ? "ltr" : undefined} placeholder={spec.kind === "href" ? "https:// or /page" : undefined} value={(value as string) ?? ""} maxLength={spec.max} disabled={!editable} onChange={(e) => onChange(e.target.value)} />}</Field>;
  }
}

function SectionForm({ section, lang, editable, onChange }: { section: PageSection; lang: Locale; editable: boolean; onChange: (c: Record<string, unknown>) => void }) {
  const spec = SECTION_SPECS[section.type]!;
  const rtl = lang === "ar";
  const c = section.content;
  const config = (c.config ?? {}) as Record<string, unknown>;
  const loc = (c[lang] ?? {}) as Record<string, unknown>;
  const setConfig = (k: string, v: unknown) => onChange({ ...c, config: { ...config, [k]: v } });
  const setLoc = (k: string, v: unknown) => onChange({ ...c, [lang]: { ...loc, [k]: v } });
  const list = spec.list;
  const configItems = (list && (config[list.key] as Record<string, unknown>[])) ?? [];
  const localeItems = (list && (loc[list.key] as Record<string, unknown>[])) ?? [];
  const count = list ? Math.max(configItems.length, localeItems.length, ...(["en", "ar"] as const).map((l) => (((c[l] as Record<string, unknown>)?.[list.key] as unknown[]) ?? []).length)) : 0;

  const setItem = (where: "config" | "locale", idx: number, k: string, v: unknown) => {
    if (!list) return;
    if (where === "config") {
      const arr = [...configItems];
      while (arr.length <= idx) arr.push({});
      arr[idx] = { ...arr[idx], [k]: v };
      setConfig(list.key, arr);
    } else {
      const arr = [...localeItems];
      while (arr.length <= idx) arr.push({});
      arr[idx] = { ...arr[idx], [k]: v };
      setLoc(list.key, arr);
    }
  };
  const removeItem = (idx: number) => {
    if (!list) return;
    const next: Record<string, unknown> = { ...c };
    if (list.config) next.config = { ...config, [list.key]: configItems.filter((_, i) => i !== idx) };
    for (const l of ["en", "ar"] as const) {
      const lo = c[l] as Record<string, unknown> | undefined;
      if (lo?.[list.key]) next[l] = { ...lo, [list.key]: (lo[list.key] as unknown[]).filter((_, i) => i !== idx) };
    }
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-5">
      {spec.config.length ? (
        <div className="flex flex-col gap-4">
          <div className="text-[11.5px] font-medium uppercase tracking-wider text-muted">Both languages</div>
          {spec.config.map((f) => <FieldInput key={f.key} spec={f} value={config[f.key]} onChange={(v) => setConfig(f.key, v)} editable={editable} rtl={false} />)}
        </div>
      ) : null}
      {spec.locale.length ? (
        <div className="flex flex-col gap-4" dir={rtl ? "rtl" : "ltr"} lang={lang}>
          <div className="text-[11.5px] font-medium uppercase tracking-wider text-muted">{rtl ? "Arabic" : "English"}</div>
          {spec.locale.map((f) => <FieldInput key={f.key} spec={f} value={loc[f.key]} onChange={(v) => setLoc(f.key, v)} editable={editable} rtl={rtl} />)}
        </div>
      ) : null}
      {list ? (
        <div>
          <div className="mb-2 text-[11.5px] font-medium uppercase tracking-wider text-muted">{list.label}</div>
          <div className="flex flex-col gap-3">
            {Array.from({ length: count }, (_, idx) => (
              <div key={idx} className="rounded-lg border border-border bg-surface-subtle p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[12.5px] font-medium text-secondary">{list.itemLabel} {idx + 1}</span>
                  {editable ? <Button size="sm" variant="danger-ghost" onClick={() => removeItem(idx)}>Remove</Button> : null}
                </div>
                <div className="grid gap-3">
                  {list.config?.map((f) => <FieldInput key={f.key} spec={f} value={configItems[idx]?.[f.key]} onChange={(v) => setItem("config", idx, f.key, v)} editable={editable} rtl={false} />)}
                  <div className="grid gap-3" dir={rtl ? "rtl" : "ltr"} lang={lang}>
                    {list.locale?.map((f) => <FieldInput key={f.key} spec={f} value={localeItems[idx]?.[f.key]} onChange={(v) => setItem("locale", idx, f.key, v)} editable={editable} rtl={rtl} />)}
                  </div>
                </div>
              </div>
            ))}
            {editable && count < list.max ? (
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() => {
                  if (list.config) setConfig(list.key, [...configItems, ...Array(Math.max(0, count - configItems.length)).fill({}), {}]);
                  else setLoc(list.key, [...localeItems, ...Array(Math.max(0, count - localeItems.length)).fill({}), {}]);
                }}
              >
                <Plus className="h-4 w-4" /> Add {list.itemLabel.toLowerCase()}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ArticlePicker({ value, onChange, editable }: { value: string[]; onChange: (v: string[]) => void; editable: boolean }) {
  const q = useQuery({ queryKey: ["articles", "live-picker"], queryFn: () => api<Paged<ArticleListItem>>("/mfm/articles", { query: { live: "true", pageSize: 100 } }) });
  const items = q.data?.items ?? [];
  return (
    <div>
      <div className="mb-1.5 text-[12.5px] font-medium text-body">Articles (published only, up to 12)</div>
      {items.length === 0 ? (
        <p className="text-[12.5px] text-muted">Publish articles first; they can then be highlighted here.</p>
      ) : (
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border border-border p-2">
          {items.map((a) => {
            const on = value.includes(a.id);
            return (
              <label key={a.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-surface-hover">
                <input type="checkbox" className="accent-[var(--color-primary)]" checked={on} disabled={!editable || (!on && value.length >= 12)} onChange={() => onChange(on ? value.filter((x) => x !== a.id) : [...value, a.id])} />
                {a.titles.en || a.titles.ar || a.internalTitle}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
