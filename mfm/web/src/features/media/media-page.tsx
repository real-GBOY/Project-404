import { useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Image as ImageIcon, Search, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/surface";
import { MediaThumb } from "@/components/media-picker";
import { cn, formatBytes, formatDate } from "@/lib/format";
import { api, ApiError, putBytes } from "@/lib/http";
import { useSession } from "@/lib/session";
import type { MediaItem, Paged } from "@/lib/types";

const ACCEPT: Record<string, { kind: "image" | "document"; maxMb: number }> = {
  "image/jpeg": { kind: "image", maxMb: 10 },
  "image/png": { kind: "image", maxMb: 10 },
  "image/webp": { kind: "image", maxMb: 10 },
  "application/pdf": { kind: "document", maxMb: 25 },
};

function readDimensions(file: File): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("image/")) return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

interface Upload {
  name: string;
  pct: number;
  error?: string;
}

export default function MediaPage() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [unused, setUnused] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [drag, setDrag] = useState(false);
  const [selected, setSelected] = useState<MediaItem | null>(null);

  const list = useQuery({
    queryKey: ["media", kind, search, unused],
    queryFn: () => api<Paged<MediaItem>>("/mfm/media", { query: { kind: kind || undefined, q: search || undefined, unused: unused ? "true" : undefined, pageSize: 60 } }),
    placeholderData: keepPreviousData,
  });

  const upload = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const rule = ACCEPT[file.type];
      const row: Upload = { name: file.name, pct: 0 };
      const update = (patch: Partial<Upload>) => setUploads((u) => u.map((x) => (x === row ? Object.assign(row, patch) : x)).slice());
      setUploads((u) => [...u, row]);
      if (!rule) {
        update({ error: "This file type isn’t allowed. Use JPEG, PNG, WebP or PDF." });
        continue;
      }
      if (file.size > rule.maxMb * 1024 * 1024) {
        update({ error: `Too large. ${rule.kind === "image" ? "Images" : "PDFs"} can be up to ${rule.maxMb} MB.` });
        continue;
      }
      try {
        const dims = await readDimensions(file);
        const begin = await api<{ fileId: string; upload: { url: string; method?: string; headers?: Record<string, string> } }>("/mfm/media/uploads", { method: "POST", body: { originalName: file.name, contentType: file.type, byteSize: file.size } });
        await putBytes(begin.upload, file, (pct) => update({ pct }));
        await api<MediaItem>("/mfm/media", { method: "POST", body: { fileId: begin.fileId, ...(dims ? dims : {}) } });
        update({ pct: 100 });
        setTimeout(() => setUploads((u) => u.filter((x) => x !== row)), 1500);
      } catch (e) {
        update({ error: e instanceof ApiError ? e.message : "The upload failed." });
      }
    }
    void qc.invalidateQueries({ queryKey: ["media"] });
  };

  const remove = async (m: MediaItem) => {
    if (!(await confirm({ title: "Delete this file?", body: "It will be removed from the library and storage.", confirm: "Delete", danger: true }))) return;
    try {
      await api(`/mfm/media/${m.id}`, { method: "DELETE" });
      setSelected(null);
      void qc.invalidateQueries({ queryKey: ["media"] });
      toast({ tone: "success", title: "File deleted" });
    } catch (e) {
      toast({ tone: "error", title: "Couldn’t delete", body: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="Media Library"
        description="Images and documents for articles and pages. Files go straight to secure storage."
        actions={can("upload", "mfm_media") ? <Button onClick={() => input.current?.click()}><UploadCloud className="h-4 w-4" /> Upload</Button> : null}
      />
      <input ref={input} type="file" multiple accept={Object.keys(ACCEPT).join(",")} className="hidden" onChange={(e) => e.target.files && void upload(e.target.files)} />

      {can("upload", "mfm_media") ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files); }}
          className={cn("mb-5 flex items-center justify-center gap-3 rounded-card border border-dashed px-6 py-6 text-[13px] transition-colors", drag ? "border-primary bg-primary-surface-pale text-primary" : "border-border-elevated text-secondary")}
        >
          <UploadCloud className="h-5 w-5" />
          Drop files here, or <button className="font-medium text-primary hover:underline" onClick={() => input.current?.click()}>browse</button> · JPEG, PNG, WebP up to 10 MB, PDF up to 25 MB
        </div>
      ) : null}

      {uploads.length ? (
        <Card className="mb-5 divide-y divide-border-row">
          {uploads.map((u, i) => (
            <div key={i} className="px-4 py-3 text-[12.5px]">
              <div className="flex justify-between gap-3"><span className="truncate font-medium">{u.name}</span><span className={u.error ? "text-danger" : "text-muted"}>{u.error ?? `${u.pct}%`}</span></div>
              {!u.error ? <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-track"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${u.pct}%` }} /></div> : null}
            </div>
          ))}
        </Card>
      ) : null}

      <Card>
        <form className="flex flex-wrap items-center gap-3 border-b border-border-row px-4 py-3" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Search media" placeholder="Search alt text, captions, folders" className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select aria-label="Type" className="w-[160px]" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All types</option>
            <option value="image">Images</option>
            <option value="document">Documents</option>
          </Select>
          <label className="flex items-center gap-2 text-[13px] text-body"><input type="checkbox" className="accent-[var(--color-primary)]" checked={unused} onChange={(e) => setUnused(e.target.checked)} /> Unused only</label>
        </form>
        {list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : !list.data ? (
          <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 lg:grid-cols-6">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</div>
        ) : list.data.items.length === 0 ? (
          <EmptyState icon={<ImageIcon className="h-5 w-5" />} title={search || kind || unused ? "Nothing matches" : "The library is empty"} description={search || kind || unused ? undefined : "Upload images and PDFs to use them in articles and pages."} />
        ) : (
          <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 lg:grid-cols-6">
            {list.data.items.map((m) => (
              <button key={m.id} onClick={() => setSelected(m)} className="group overflow-hidden rounded-lg border border-border text-start transition-colors hover:border-primary">
                {m.kind === "image" ? <MediaThumb id={m.id} alt={m.altEn ?? ""} className="aspect-square" /> : <div className="flex aspect-square flex-col items-center justify-center gap-2 bg-surface-subtle text-muted"><FileText className="h-7 w-7" /><span className="text-[11px] uppercase">PDF</span></div>}
                <div className="px-2.5 py-2">
                  <div className="truncate text-[12px] font-medium text-body">{m.altEn || m.captionEn || "No alt text"}</div>
                  <div className="text-[11px] text-muted">{formatBytes(m.byteSize)}{m.usageCount ? ` · used ${m.usageCount}×` : ""}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      {selected ? <MediaDetails item={selected} onClose={() => setSelected(null)} onDelete={() => void remove(selected)} /> : null}
    </>
  );
}

function MediaDetails({ item, onClose, onDelete }: { item: MediaItem; onClose: () => void; onDelete: () => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ altEn: item.altEn ?? "", altAr: item.altAr ?? "", captionEn: item.captionEn ?? "", captionAr: item.captionAr ?? "", attribution: item.attribution ?? "", folder: item.folder });
  const usages = useQuery({ queryKey: ["media", item.id, "usages"], queryFn: () => api<{ ownerType: string; ownerId: string }[]>(`/mfm/media/${item.id}/usages`) });
  const editable = can("update", "mfm_media");
  const save = useMutation({
    mutationFn: () => api<MediaItem>(`/mfm/media/${item.id}`, { method: "PATCH", body: { altEn: f.altEn || null, altAr: f.altAr || null, captionEn: f.captionEn || null, captionAr: f.captionAr || null, attribution: f.attribution || null, folder: f.folder } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["media"] });
      toast({ tone: "success", title: "Details saved" });
      onClose();
    },
    onError: (e) => toast({ tone: "error", title: "Couldn’t save", body: e instanceof Error ? e.message : undefined }),
  });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="File details"
      wide
      footer={
        <>
          {can("delete", "mfm_media") ? <Button variant="danger-ghost" className="me-auto" disabled={!!usages.data?.length} onClick={onDelete}><Trash2 className="h-4 w-4" /> Delete</Button> : null}
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {editable ? <Button loading={save.isPending} onClick={() => save.mutate()}>Save details</Button> : null}
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[1fr_1.1fr]">
        <div>
          {item.kind === "image" ? <MediaThumb id={item.id} className="aspect-[4/3] rounded-lg" /> : <div className="flex aspect-[4/3] items-center justify-center rounded-lg bg-surface-subtle"><FileText className="h-10 w-10 text-muted" /></div>}
          <dl className="mt-4 grid grid-cols-2 gap-y-2 text-[12.5px]">
            <dt className="text-muted">Type</dt><dd>{item.mimeType}</dd>
            <dt className="text-muted">Size</dt><dd>{formatBytes(item.byteSize)}</dd>
            {item.width ? <><dt className="text-muted">Dimensions</dt><dd className="font-mono">{item.width} × {item.height}</dd></> : null}
            <dt className="text-muted">Uploaded</dt><dd>{formatDate(item.createdAt)}</dd>
          </dl>
          <div className="mt-4">
            <div className="mb-1.5 text-[12px] font-medium text-muted">Used in</div>
            {usages.data?.length ? <div className="flex flex-wrap gap-1.5">{usages.data.map((u) => <Badge key={u.ownerType + u.ownerId} tone="primary">{u.ownerType}</Badge>)}</div> : <p className="text-[12.5px] text-muted">Not used anywhere yet.</p>}
            {usages.data?.length ? <p className="mt-2 text-[12px] text-secondary">Remove it from those places before deleting.</p> : null}
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <Field label="Alt text (English)" hint="Describes the image for screen readers and search engines.">{(p) => <Input {...p} value={f.altEn} maxLength={300} disabled={!editable} onChange={(e) => setF({ ...f, altEn: e.target.value })} />}</Field>
          <Field label="Alt text (Arabic)">{(p) => <Input {...p} dir="rtl" lang="ar" value={f.altAr} maxLength={300} disabled={!editable} onChange={(e) => setF({ ...f, altAr: e.target.value })} />}</Field>
          <Field label="Caption (English)">{(p) => <Textarea {...p} value={f.captionEn} maxLength={500} disabled={!editable} onChange={(e) => setF({ ...f, captionEn: e.target.value })} className="min-h-[60px]" />}</Field>
          <Field label="Caption (Arabic)">{(p) => <Textarea {...p} dir="rtl" lang="ar" value={f.captionAr} maxLength={500} disabled={!editable} onChange={(e) => setF({ ...f, captionAr: e.target.value })} className="min-h-[60px]" />}</Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Credit">{(p) => <Input {...p} value={f.attribution} maxLength={200} disabled={!editable} onChange={(e) => setF({ ...f, attribution: e.target.value })} />}</Field>
            <Field label="Folder">{(p) => <Input {...p} value={f.folder} maxLength={80} disabled={!editable} onChange={(e) => setF({ ...f, folder: e.target.value })} />}</Field>
          </div>
        </div>
      </div>
    </Modal>
  );
}
