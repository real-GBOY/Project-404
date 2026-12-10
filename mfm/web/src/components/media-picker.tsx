import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, ImageIcon, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Modal } from "@/components/ui/overlay";
import { EmptyState, Spinner } from "@/components/ui/surface";
import { cn } from "@/lib/format";
import { api } from "@/lib/http";
import { useMediaUrl } from "@/lib/media-url";
import type { MediaItem, Paged } from "@/lib/types";

export function MediaThumb({ id, alt, className }: { id: string | null | undefined; alt?: string; className?: string }) {
  const url = useMediaUrl(id);
  return (
    <div className={cn("flex items-center justify-center overflow-hidden bg-surface-track", className)}>
      {url ? <img src={url} alt={alt ?? ""} className="h-full w-full object-cover" loading="lazy" /> : <ImageIcon className="h-5 w-5 text-faint" aria-hidden="true" />}
    </div>
  );
}

/** Pick an existing item from the media library (images by default). */
export function MediaPicker({ open, onOpenChange, onPick, kind = "image" }: { open: boolean; onOpenChange: (v: boolean) => void; onPick: (m: MediaItem) => void; kind?: "image" | "document" }) {
  const [q, setQ] = useState("");
  const list = useQuery({
    queryKey: ["media", "picker", kind, q],
    queryFn: () => api<Paged<MediaItem>>("/mfm/media", { query: { kind, q: q || undefined, pageSize: 60 } }),
    enabled: open,
  });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={kind === "image" ? "Choose an image" : "Choose a document"} description="From the media library. Upload new files in Media Library." wide>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <Input placeholder="Search alt text, captions or folders" className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search media" />
      </div>
      {!list.data ? (
        <Spinner />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<ImageIcon className="h-5 w-5" />} title="Nothing here yet" description="Upload files in the Media Library first." />
      ) : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {list.data.items.map((m) => (
            <button key={m.id} onClick={() => { onPick(m); onOpenChange(false); }} className="group overflow-hidden rounded-lg border border-border text-start transition-colors hover:border-primary focus-visible:border-primary">
              {m.kind === "image" ? <MediaThumb id={m.id} alt={m.altEn ?? ""} className="aspect-[4/3]" /> : <div className="flex aspect-[4/3] items-center justify-center bg-surface-subtle"><FileText className="h-6 w-6 text-muted" /></div>}
              <div className="truncate px-2 py-1.5 text-[11.5px] text-secondary">{m.altEn || m.captionEn || m.folder || m.mimeType}</div>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** A form control: shows the chosen image with change and remove buttons. */
export function MediaField({ value, onChange, disabled, label = "Choose image" }: { value: string | null; onChange: (id: string | null) => void; disabled?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      {value ? (
        <div className="relative overflow-hidden rounded-lg border border-border">
          <MediaThumb id={value} className="aspect-[16/9]" />
          {!disabled ? (
            <div className="absolute right-2 top-2 flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
                Change
              </Button>
              <Button size="icon" variant="secondary" aria-label="Remove image" className="h-8 w-8" onClick={() => onChange(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={() => setOpen(true)} className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-elevated bg-surface-subtle text-[12.5px] text-secondary transition-colors hover:border-primary hover:text-primary disabled:opacity-60">
          <ImageIcon className="h-5 w-5" />
          {label}
        </button>
      )}
      <MediaPicker open={open} onOpenChange={setOpen} onPick={(m) => onChange(m.id)} />
    </div>
  );
}
