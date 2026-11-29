import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Eye, History, PenLine, Plus, RotateCcw, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { Card, ErrorState, Spinner, StatusBadge } from "@/components/ui/surface";
import { MediaField } from "@/components/media-picker";
import { RichEditor } from "@/components/rich-editor";
import { cn, formatDateTime, stableStringify, STATUS_LABEL, timeAgo, toLocalInput } from "@/lib/format";
import { api, ApiError } from "@/lib/http";
import { termName, useCategories, usePeople, useTags } from "@/lib/queries";
import { useSession } from "@/lib/session";
import type { ArticleAction, ArticleDetail, Locale, Revision, RichDoc } from "@/lib/types";

interface LocaleForm {
  title: string;
  slug: string;
  excerpt: string;
  body: RichDoc;
  seoTitle: string;
  seoDescription: string;
  ogTitle: string;
  ogDescription: string;
  ogMediaId: string | null;
  canonicalUrl: string;
  robots: string;
}
interface FormState {
  internalTitle: string;
  categoryId: string;
  featuredMediaId: string | null;
  featured: boolean;
  tagIds: string[];
  locales: Partial<Record<Locale, LocaleForm>>;
}

const EMPTY_DOC: RichDoc = { type: "doc", content: [] };
const emptyLocale = (): LocaleForm => ({ title: "", slug: "", excerpt: "", body: EMPTY_DOC, seoTitle: "", seoDescription: "", ogTitle: "", ogDescription: "", ogMediaId: null, canonicalUrl: "", robots: "index,follow" });

function fromDetail(d: ArticleDetail): FormState {
  const locales: FormState["locales"] = {};
  for (const l of ["en", "ar"] as const) {
    const x = d.content.locales[l];
    if (x)
      locales[l] = {
        title: x.title,
        slug: x.slug,
        excerpt: x.excerpt ?? "",
        body: x.body ?? EMPTY_DOC,
        seoTitle: x.seoTitle ?? "",
        seoDescription: x.seoDescription ?? "",
        ogTitle: x.ogTitle ?? "",
        ogDescription: x.ogDescription ?? "",
        ogMediaId: x.ogMediaId,
        canonicalUrl: x.canonicalUrl ?? "",
        robots: x.robots,
      };
  }
  return { internalTitle: d.content.internalTitle, categoryId: d.content.categoryId ?? "", featuredMediaId: d.content.featuredMediaId, featured: d.content.featured, tagIds: d.content.tagIds, locales };
}

const ACTION_LABEL: Record<ArticleAction, string> = {
  submit: "Submit for review",
  request_changes: "Request changes",
  approve: "Approve",
  schedule: "Schedule",
  unschedule: "Unschedule",
  publish: "Publish now",
  unpublish: "Take off website",
  archive: "Archive",
  restore: "Restore",
};
const PRIMARY: ArticleAction[] = ["submit", "approve", "publish"];

const nul = (s: string) => (s.trim() ? s.trim() : null);

export default function ArticleEditor() {
  const { id } = useParams();
  const isNew = !id;
  const { can } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const who = usePeople(can("read", "organization"));
  const cats = useCategories();
  const tags = useTags();
  const seoAllowed = can("manage", "mfm_seo");

  const detail = useQuery({ queryKey: ["article", id], queryFn: () => api<ArticleDetail>(`/mfm/articles/${id}`), enabled: !isNew });
  const [form, setForm] = useState<FormState | null>(isNew ? { internalTitle: "", categoryId: "", featuredMediaId: null, featured: false, tagIds: [], locales: { en: emptyLocale() } } : null);
  const [base, setBase] = useState<string>(isNew ? "" : "");
  const [lang, setLang] = useState<Locale>("en");
  const [preview, setPreview] = useState(false);
  const [modal, setModal] = useState<null | "note" | "schedule" | "history">(null);
  const [note, setNote] = useState("");
  const [when, setWhen] = useState(toLocalInput(new Date(Date.now() + 24 * 3600_000)));
  const [error, setError] = useState<{ message: string; problems?: string[] } | null>(null);

  useEffect(() => {
    if (detail.data) {
      leaving.current = false;
      const f = fromDetail(detail.data);
      setForm(f);
      setBase(stableStringify(f));
      if (!f.locales[lang]) setLang(f.locales.en ? "en" : "ar");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.data]);

  const dirty = form !== null && stableStringify(form) !== base;
  /** Set just before navigating after a successful save or delete, so the guard does not fire. */
  const leaving = useRef(false);
  const d = detail.data;
  const editable = isNew || (d?.canEdit ?? false);

  // Unsaved-changes protection: in-app navigation and tab close.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !leaving.current && dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state === "blocked") {
      void confirm({ title: "Leave without saving?", body: "Your changes to this article will be lost.", confirm: "Leave", danger: true }).then((ok) => (ok ? blocker.proceed() : blocker.reset()));
    }
  }, [blocker, confirm]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const payload = (f: FormState, saveRevision?: boolean) => {
    const locales: Record<string, unknown> = {};
    for (const l of ["en", "ar"] as const) {
      const x = f.locales[l];
      if (!x || !x.title.trim()) continue;
      locales[l] = {
        title: x.title.trim(),
        ...(x.slug.trim() ? { slug: x.slug.trim() } : {}),
        excerpt: nul(x.excerpt),
        body: x.body,
        ...(seoAllowed
          ? { seoTitle: nul(x.seoTitle), seoDescription: nul(x.seoDescription), ogTitle: nul(x.ogTitle), ogDescription: nul(x.ogDescription), ogMediaId: x.ogMediaId, canonicalUrl: nul(x.canonicalUrl), robots: x.robots }
          : {}),
      };
    }
    const removeLocales = d ? (["en", "ar"] as const).filter((l) => d.content.locales[l] && !locales[l]) : [];
    return {
      internalTitle: f.internalTitle.trim() || f.locales.en?.title.trim() || f.locales.ar?.title.trim() || "Untitled article",
      categoryId: f.categoryId || null,
      featuredMediaId: f.featuredMediaId,
      featured: f.featured,
      tagIds: f.tagIds,
      locales,
      ...(isNew ? {} : { ...(removeLocales.length ? { removeLocales } : {}), ...(saveRevision ? { saveRevision: true } : {}) }),
    };
  };

  const onError = (e: unknown) => {
    const details = e instanceof ApiError ? (e.details as { problems?: string[]; issues?: unknown } | undefined) : undefined;
    setError({ message: e instanceof Error ? e.message : "Something went wrong.", problems: details?.problems });
  };

  const save = useMutation({
    mutationFn: (opts: { saveRevision?: boolean }) =>
      isNew ? api<ArticleDetail>("/mfm/articles", { method: "POST", body: payload(form!) }) : api<ArticleDetail>(`/mfm/articles/${id}`, { method: "PATCH", body: payload(form!, opts.saveRevision) }),
    onSuccess: (res, opts) => {
      setError(null);
      const f = fromDetail(res);
      setBase(stableStringify(f));
      setForm(f);
      qc.setQueryData(["article", res.id], res);
      void qc.invalidateQueries({ queryKey: ["articles"] });
      toast({ tone: "success", title: isNew ? "Draft created" : opts.saveRevision ? "Saved as a version" : "Saved" });
      if (isNew) {
        leaving.current = true;
        navigate(`/articles/${res.id}`, { replace: true });
      }
    },
    onError,
  });

  const act = useMutation({
    mutationFn: ({ action, body }: { action: ArticleAction; body?: object }) =>
      api<ArticleDetail>(`/mfm/articles/${id}/${action.replace("_", "-")}`, { method: "POST", body: body ?? {} }),
    onSuccess: (res, v) => {
      setError(null);
      setModal(null);
      setNote("");
      qc.setQueryData(["article", res.id], res);
      void qc.invalidateQueries({ queryKey: ["articles"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
      toast({ tone: "success", title: `${ACTION_LABEL[v.action]}: done`, body: `Status is now ${STATUS_LABEL[res.status].toLowerCase()}.` });
    },
    onError,
  });

  const run = async (action: ArticleAction) => {
    if (dirty) {
      toast({ tone: "info", title: "Save your changes first", body: "Workflow actions apply to the saved version." });
      return;
    }
    if (action === "request_changes") return setModal("note");
    if (action === "schedule") return setModal("schedule");
    if (["unpublish", "archive"].includes(action)) {
      const ok = await confirm({ title: action === "archive" ? "Archive this article?" : "Take this article off the website?", body: action === "archive" ? "It will be removed from the website and hidden from lists. You can restore it later." : "Visitors will no longer see it. Your edits are kept.", confirm: ACTION_LABEL[action], danger: true });
      if (!ok) return;
    }
    if (action === "publish") {
      const ok = await confirm({ title: "Publish now?", body: "This version goes live on the website immediately.", confirm: "Publish" });
      if (!ok) return;
    }
    act.mutate({ action });
  };

  const remove = async () => {
    const ok = await confirm({ title: "Delete this article?", body: "It will be removed from the workspace. This cannot be undone from the dashboard.", confirm: "Delete", danger: true });
    if (!ok) return;
    try {
      await api(`/mfm/articles/${id}`, { method: "DELETE" });
      leaving.current = true;
      void qc.invalidateQueries({ queryKey: ["articles"] });
      toast({ tone: "success", title: "Article deleted" });
      navigate("/articles", { replace: true });
    } catch (e) {
      onError(e);
    }
  };

  if (!isNew && detail.isError) return <Card><ErrorState error={detail.error} onRetry={() => void detail.refetch()} /></Card>;
  if (!form) return <Spinner label="Opening the article" />;

  const L = form.locales[lang];
  const setL = (patch: Partial<LocaleForm>) => setForm((f) => (f ? { ...f, locales: { ...f.locales, [lang]: { ...(f.locales[lang] ?? emptyLocale()), ...patch } } } : f));
  const rtl = lang === "ar";
  const actions = d?.availableActions ?? [];

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link to="/articles" className="mb-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-secondary hover:text-primary">
            <ArrowLeft className="h-3.5 w-3.5" /> Articles
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="truncate font-display text-[22px] font-semibold tracking-[-0.01em]">{form.locales.en?.title || form.locales.ar?.title || (isNew ? "New article" : form.internalTitle)}</h1>
            {d ? <StatusBadge status={d.status} live={d.isLive} /> : <StatusBadge status="draft" />}
          </div>
          <p className="mt-1 text-[12.5px] text-muted">
            {isNew ? "A private draft until it’s reviewed and published." : <>By {who(d?.authorId)} · edited {timeAgo(d?.updatedAt)}{dirty ? <span className="ms-2 font-medium text-warning">· Unsaved changes</span> : null}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
            {preview ? <><PenLine className="h-4 w-4" /> Edit</> : <><Eye className="h-4 w-4" /> Preview</>}
          </Button>
          {!isNew ? (
            <Button variant="secondary" onClick={() => setModal("history")}>
              <History className="h-4 w-4" /> History
            </Button>
          ) : null}
          {editable ? (
            <Button variant={dirty || isNew ? "primary" : "secondary"} loading={save.isPending} disabled={!dirty && !isNew} onClick={() => save.mutate({})}>
              {isNew ? "Create draft" : "Save"}
            </Button>
          ) : null}
          {actions.filter((a) => PRIMARY.includes(a)).map((a) => (
            <Button key={a} loading={act.isPending && act.variables?.action === a} onClick={() => void run(a)}>
              {ACTION_LABEL[a]}
            </Button>
          ))}
        </div>
      </div>

      {d?.isLive && d.hasUnpublishedChanges ? (
        <div className="mb-5 flex items-start gap-3 rounded-lg border border-info-border bg-info-surface px-4 py-3 text-[13px] text-info">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          The website still shows the last published version. These edits go live only after they are reviewed and published again.
        </div>
      ) : null}
      {d && !d.canEdit && d.status !== "archived" ? (
        <div className="mb-5 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-[13px] text-secondary">
          {d.status === "in_review" ? "This article is with a reviewer, so it’s read-only until they respond." : d.status === "scheduled" ? "Scheduled articles are locked. Unschedule to make changes." : "You can view this article but not edit it."}
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="mb-5 rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-[13px] text-danger">
          <div className="font-medium">{error.message}</div>
          {error.problems?.length ? <ul className="mt-1.5 list-disc ps-5">{error.problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Writing area */}
        <div className="min-w-0">
          <div className="mb-4 flex items-center gap-2">
            <div role="tablist" aria-label="Language" className="inline-flex rounded-lg border border-border bg-surface p-1">
              {(["en", "ar"] as const).map((l) => (
                <button key={l} role="tab" aria-selected={lang === l} onClick={() => setLang(l)} className={cn("h-8 rounded-md px-3.5 text-[12.5px] font-medium transition-colors", lang === l ? "bg-primary text-white" : "text-secondary hover:text-foreground", !form.locales[l] && lang !== l && "text-faint")}>
                  {l === "en" ? "English" : "العربية"}
                  {!form.locales[l] ? " +" : ""}
                </button>
              ))}
            </div>
            {L && editable && Object.keys(form.locales).length > 1 ? (
              <Button
                variant="danger-ghost"
                size="sm"
                onClick={async () => {
                  if (await confirm({ title: `Remove the ${rtl ? "Arabic" : "English"} version?`, body: "Its text, SEO and slug are removed when you save.", confirm: "Remove", danger: true }))
                    setForm((f) => {
                      if (!f) return f;
                      const { [lang]: _gone, ...rest } = f.locales;
                      return { ...f, locales: rest };
                    });
                }}
              >
                Remove this language
              </Button>
            ) : null}
          </div>

          {!L ? (
            <Card className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <p className="font-display text-[15px] font-semibold">{rtl ? "No Arabic version yet" : "No English version yet"}</p>
              <p className="mt-1.5 text-[13px] text-secondary">Each language has its own title, text, URL and SEO.</p>
              {editable ? (
                <Button className="mt-5" onClick={() => setL({})}>
                  <Plus className="h-4 w-4" /> Add {rtl ? "Arabic" : "English"} version
                </Button>
              ) : null}
            </Card>
          ) : preview ? (
            <Card className="px-8 py-10" dir={rtl ? "rtl" : "ltr"} lang={lang}>
              <p className="mb-3 text-[12px] uppercase tracking-[0.14em] text-primary">{termName(cats.data?.find((c) => c.id === form.categoryId)) === "Untitled" ? "Article" : termName(cats.data?.find((c) => c.id === form.categoryId))}</p>
              <h1 className="font-display text-[34px] font-semibold leading-tight tracking-[-0.015em]">{L.title || "Untitled"}</h1>
              {L.excerpt ? <p className="mt-4 text-[17px] text-secondary">{L.excerpt}</p> : null}
              <div className="mt-6 [&_.prose-editor]:px-0">
                <RichEditor value={L.body} dir={rtl ? "rtl" : "ltr"} editable={false} />
              </div>
            </Card>
          ) : (
            <div className="flex flex-col gap-4" dir={rtl ? "rtl" : "ltr"} lang={lang}>
              <input
                aria-label="Title"
                placeholder={rtl ? "العنوان" : "Article title"}
                className="w-full bg-transparent font-display text-[30px] font-semibold leading-tight tracking-[-0.015em] text-foreground placeholder:text-faint focus:outline-none"
                value={L.title}
                disabled={!editable}
                onChange={(e) => setL({ title: e.target.value })}
              />
              <Textarea aria-label="Excerpt" placeholder={rtl ? "ملخص قصير يظهر في قوائم المقالات" : "A short summary shown in article lists and previews"} value={L.excerpt} maxLength={400} disabled={!editable} onChange={(e) => setL({ excerpt: e.target.value })} className="min-h-[64px] border-dashed bg-transparent" />
              <RichEditor value={L.body} onChange={(body) => setL({ body })} dir={rtl ? "rtl" : "ltr"} editable={editable} placeholder={rtl ? "ابدأ الكتابة…" : "Start writing…"} />
            </div>
          )}
        </div>

        {/* Side panel */}
        <aside className="flex flex-col gap-4">
          {d && actions.some((a) => !PRIMARY.includes(a)) ? (
            <Card className="p-4">
              <div className="mb-3 text-[12px] font-medium uppercase tracking-wider text-muted">Publishing</div>
              <div className="flex flex-wrap gap-2">
                {actions.filter((a) => !PRIMARY.includes(a)).map((a) => (
                  <Button key={a} size="sm" variant={a === "archive" || a === "unpublish" ? "danger-ghost" : "secondary"} onClick={() => void run(a)}>
                    {ACTION_LABEL[a]}
                  </Button>
                ))}
              </div>
              {d.scheduledAt && d.status === "scheduled" ? <p className="mt-3 text-[12.5px] text-secondary">Publishes {formatDateTime(d.scheduledAt)}</p> : null}
            </Card>
          ) : null}

          <Card className="flex flex-col gap-4 p-4">
            <Field label="Internal title" hint="Only the team sees this.">
              {(p) => <Input {...p} value={form.internalTitle} disabled={!editable} placeholder="e.g. Gen Z summit recap" onChange={(e) => setForm({ ...form, internalTitle: e.target.value })} />}
            </Field>
            <Field label="Category">
              {(p) => (
                <Select {...p} value={form.categoryId} disabled={!editable} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  <option value="">No category</option>
                  {(cats.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {termName(c)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div>
              <div className="mb-1.5 text-[12.5px] font-medium text-body">Tags</div>
              {(tags.data ?? []).length ? (
                <div className="flex flex-wrap gap-1.5">
                  {tags.data!.map((t) => {
                    const on = form.tagIds.includes(t.id);
                    return (
                      <button key={t.id} type="button" disabled={!editable} aria-pressed={on} onClick={() => setForm({ ...form, tagIds: on ? form.tagIds.filter((x) => x !== t.id) : [...form.tagIds, t.id] })} className={cn("h-7 rounded-full border px-3 text-[12px] transition-colors disabled:opacity-60", on ? "border-primary bg-primary-surface text-primary-deep" : "border-border text-secondary hover:border-primary-border")}>
                        {termName(t)}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12.5px] text-muted">No tags yet. Create them under Tags.</p>
              )}
            </div>
            <Checkbox label={<span className="inline-flex items-center gap-1.5"><Star className="h-3.5 w-3.5 text-warning" /> Feature this article</span>} checked={form.featured} disabled={!editable} onChange={(v) => setForm({ ...form, featured: v })} />
            <div>
              <div className="mb-1.5 text-[12.5px] font-medium text-body">Featured image</div>
              <MediaField value={form.featuredMediaId} disabled={!editable} onChange={(v) => setForm({ ...form, featuredMediaId: v })} />
            </div>
          </Card>

          {L ? <SeoPanel lang={lang} L={L} setL={setL} editable={editable} seoAllowed={seoAllowed} /> : null}

          {d ? (
            <Card className="p-4">
              <div className="mb-3 text-[12px] font-medium uppercase tracking-wider text-muted">Workflow history</div>
              {d.history.length ? (
                <ol className="relative flex flex-col gap-3 border-s border-border ps-4">
                  {d.history.map((h, i) => (
                    <li key={i} className="text-[12.5px]">
                      <span className="absolute -start-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-primary" />
                      <span className="font-medium text-foreground">{STATUS_LABEL[h.to] ?? h.to}</span>
                      <span className="text-muted"> · {h.actorId ? who(h.actorId) : "Scheduler"} · {timeAgo(h.at)}</span>
                      {h.note ? <p className="mt-1 rounded-md bg-surface-subtle px-2.5 py-1.5 text-secondary">{h.note}</p> : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-[12.5px] text-muted">No workflow steps yet.</p>
              )}
              {d.canEdit && can("delete", "mfm_article") && !d.isLive ? (
                <Button variant="danger-ghost" size="sm" className="mt-4" onClick={() => void remove()}>
                  Delete article
                </Button>
              ) : null}
            </Card>
          ) : null}
        </aside>
      </div>

      <Modal
        open={modal === "note"}
        onOpenChange={(o) => !o && setModal(null)}
        title="Request changes"
        description="Tell the author what to fix. They’ll see this note on the article."
        footer={<><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button disabled={!note.trim()} loading={act.isPending} onClick={() => act.mutate({ action: "request_changes", body: { note } })}>Send back to author</Button></>}
      >
        <Textarea aria-label="Note for the author" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Add the speakers’ names and a photo credit." autoFocus />
      </Modal>
      <Modal
        open={modal === "schedule"}
        onOpenChange={(o) => !o && setModal(null)}
        title="Schedule publication"
        description="The article goes live automatically at this time."
        footer={<><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate({ action: "schedule", body: { scheduledAt: new Date(when).toISOString() } })}>Schedule</Button></>}
      >
        <Field label="Publish on" hint="Your local time.">{(p) => <Input {...p} type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} />}</Field>
      </Modal>
      {!isNew ? <HistoryModal open={modal === "history"} onClose={() => setModal(null)} id={id!} editable={editable} onRestored={(res) => { qc.setQueryData(["article", res.id], res); }} /> : null}
    </div>
  );
}

function SeoPanel({ lang, L, setL, editable, seoAllowed }: { lang: Locale; L: LocaleForm; setL: (p: Partial<LocaleForm>) => void; editable: boolean; seoAllowed: boolean }) {
  const rtl = lang === "ar";
  const title = L.seoTitle || L.title;
  const desc = L.seoDescription || L.excerpt;
  const missing = [!L.seoDescription && !L.excerpt ? "Add a meta description or an excerpt" : null, title.length > 60 ? "The search title may be cut off" : null].filter(Boolean) as string[];
  const lock = !editable || !seoAllowed;
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <div className="text-[12px] font-medium uppercase tracking-wider text-muted">SEO · {rtl ? "Arabic" : "English"}</div>
        {!seoAllowed ? <span className="text-[11.5px] text-muted">Managed by SEO editors</span> : null}
      </div>
      <div dir={rtl ? "rtl" : "ltr"} lang={lang} className="rounded-lg border border-border bg-surface-subtle p-3">
        <div className="truncate text-[12px] text-success">mfmpr.com{rtl ? "/ar" : ""}/articles/{L.slug || "…"}</div>
        <div className="mt-0.5 line-clamp-1 text-[15px] text-[#1a0dab]">{title || "Title shown in search results"}</div>
        <div className="mt-0.5 line-clamp-2 text-[12.5px] text-secondary">{desc || "The description search engines show under the title."}</div>
      </div>
      {missing.length ? (
        <ul className="flex flex-col gap-1 text-[12px] text-warning">
          {missing.map((m) => (
            <li key={m} className="flex gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{m}</li>
          ))}
        </ul>
      ) : null}
      <Field label="URL slug" hint="Leave empty to generate it from the title.">{(p) => <Input {...p} dir="ltr" value={L.slug} disabled={!editable} onChange={(e) => setL({ slug: e.target.value })} />}</Field>
      <Field label="Search title" counter={{ value: L.seoTitle.length, max: 70, ideal: [30, 60] }}>{(p) => <Input {...p} value={L.seoTitle} maxLength={70} disabled={lock} placeholder={L.title} onChange={(e) => setL({ seoTitle: e.target.value })} />}</Field>
      <Field label="Meta description" counter={{ value: L.seoDescription.length, max: 170, ideal: [70, 160] }}>{(p) => <Textarea {...p} value={L.seoDescription} maxLength={170} disabled={lock} placeholder={L.excerpt} onChange={(e) => setL({ seoDescription: e.target.value })} />}</Field>
      <details className="group">
        <summary className="cursor-pointer text-[12.5px] font-medium text-primary">Social sharing and advanced</summary>
        <div className="mt-3 flex flex-col gap-4">
          <Field label="Share title" counter={{ value: L.ogTitle.length, max: 95 }}>{(p) => <Input {...p} value={L.ogTitle} maxLength={95} disabled={lock} onChange={(e) => setL({ ogTitle: e.target.value })} />}</Field>
          <Field label="Share description" counter={{ value: L.ogDescription.length, max: 200 }}>{(p) => <Textarea {...p} value={L.ogDescription} maxLength={200} disabled={lock} onChange={(e) => setL({ ogDescription: e.target.value })} />}</Field>
          <div>
            <div className="mb-1.5 text-[12.5px] font-medium text-body">Share image</div>
            <MediaField value={L.ogMediaId} disabled={lock} onChange={(v) => setL({ ogMediaId: v })} label="Uses the featured image if empty" />
          </div>
          <Field label="Canonical URL" hint="Only if this article was first published elsewhere.">{(p) => <Input {...p} dir="ltr" value={L.canonicalUrl} disabled={lock} placeholder="https://" onChange={(e) => setL({ canonicalUrl: e.target.value })} />}</Field>
          <Field label="Search engines">
            {(p) => (
              <Select {...p} value={L.robots} disabled={lock} onChange={(e) => setL({ robots: e.target.value })}>
                <option value="index,follow">Show in search results</option>
                <option value="noindex,follow">Hide from search results</option>
                <option value="index,nofollow">Show, but don’t follow links</option>
                <option value="noindex,nofollow">Hide and don’t follow links</option>
              </Select>
            )}
          </Field>
        </div>
      </details>
    </Card>
  );
}

function HistoryModal({ open, onClose, id, editable, onRestored }: { open: boolean; onClose: () => void; id: string; editable: boolean; onRestored: (d: ArticleDetail) => void }) {
  const { can } = useSession();
  const who = usePeople(can("read", "organization"));
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const revs = useQuery({ queryKey: ["article", id, "revisions"], queryFn: () => api<Revision[]>(`/mfm/articles/${id}/revisions`), enabled: open });
  const REASON: Record<string, string> = { save: "Saved version", submit: "Submitted for review", approve: "Approved", publish: "Published", restore: "Restored" };
  const restore = async (n: number) => {
    if (!(await confirm({ title: `Restore version ${n}?`, body: "The working copy is replaced with this version. The current text is kept in history.", confirm: "Restore" }))) return;
    try {
      const res = await api<ArticleDetail>(`/mfm/articles/${id}/revisions/${n}/restore`, { method: "POST" });
      onRestored(res);
      void qc.invalidateQueries({ queryKey: ["article", id, "revisions"] });
      toast({ tone: "success", title: `Version ${n} restored` });
      onClose();
    } catch (e) {
      toast({ tone: "error", title: "Couldn’t restore", body: e instanceof Error ? e.message : undefined });
    }
  };
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Version history" description="Versions are kept when you save a version, submit, approve or publish.">
      {!revs.data ? (
        <Spinner />
      ) : revs.data.length === 0 ? (
        <p className="text-[13px] text-secondary">No saved versions yet. Use Save to keep a version, or submit the article.</p>
      ) : (
        <ul className="divide-y divide-border-row">
          {revs.data.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-3">
              <div>
                <div className="text-[13.5px] font-medium">
                  <span className="me-2 font-mono text-[12px] text-muted">v{r.number}</span>
                  {REASON[r.reason] ?? r.reason}
                </div>
                <div className="text-[12px] text-muted">
                  {who(r.editorId)} · {formatDateTime(r.createdAt)}
                </div>
              </div>
              {editable ? (
                <Button size="sm" variant="secondary" onClick={() => void restore(r.number)}>
                  <RotateCcw className="h-3.5 w-3.5" /> Restore
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
