import type { ReactNode } from "react";
import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import { cn, STATUS_LABEL } from "@/lib/format";
import { Button } from "./button";

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-card border border-border bg-surface", className)} {...p}>
      {children}
    </div>
  );
}

export function CardHeader({ title, action, subtitle }: { title: ReactNode; action?: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border-row px-5 py-4">
      <div>
        <h2 className="font-display text-[15px] font-semibold text-foreground">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[12.5px] text-muted">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <div className="mb-1.5 text-[11.5px] font-medium uppercase tracking-[0.14em] text-primary">{eyebrow}</div> : null}
        <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.015em] text-foreground">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-[13.5px] text-secondary">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const TONES: Record<string, string> = {
  draft: "bg-neutral-tone-surface text-neutral-tone",
  in_review: "bg-info-surface text-info",
  changes_requested: "bg-warning-surface text-warning",
  approved: "bg-primary-surface text-primary-deep",
  scheduled: "bg-[#efe8fb] text-[#5a3d99]",
  published: "bg-success-surface text-success",
  archived: "bg-surface-track text-muted",
};

export function StatusBadge({ status, live }: { status: string; live?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("inline-flex h-[22px] items-center rounded-badge px-2.5 text-[11.5px] font-medium", TONES[status] ?? TONES.draft)}>{STATUS_LABEL[status] ?? status}</span>
      {live && status !== "published" ? (
        <span className="inline-flex h-[22px] items-center gap-1 rounded-badge bg-success-surface px-2 text-[11px] font-medium text-success" title="A published version is live on the website">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          Live
        </span>
      ) : null}
    </span>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "primary" | "success" | "warning" | "danger" | "info" }) {
  const t = {
    neutral: "bg-neutral-tone-surface text-neutral-tone",
    primary: "bg-primary-surface text-primary-deep",
    success: "bg-success-surface text-success",
    warning: "bg-warning-surface text-warning",
    danger: "bg-danger-surface text-danger",
    info: "bg-info-surface text-info",
  }[tone];
  return <span className={cn("inline-flex h-[22px] items-center rounded-badge px-2.5 text-[11.5px] font-medium", t)}>{children}</span>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      {label}…
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-surface-track", className)} aria-hidden="true" />;
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary-surface text-primary">{icon ?? <Inbox className="h-5 w-5" />}</div>
      <h3 className="font-display text-[15px] font-semibold text-foreground">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-[13px] text-secondary">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-danger-surface text-danger">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h3 className="font-display text-[15px] font-semibold">Couldn’t load this</h3>
      <p className="mt-1.5 max-w-sm text-[13px] text-secondary">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-5" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
