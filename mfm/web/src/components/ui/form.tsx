import { forwardRef, useId, type ReactNode } from "react";
import { cn } from "@/lib/format";

const control =
  "w-full rounded-control border border-border bg-surface px-3 text-[13.5px] text-foreground placeholder:text-placeholder transition-colors focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary-border/60 disabled:bg-surface-subtle disabled:text-muted aria-[invalid=true]:border-danger";

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(control, "h-10", className)} {...p} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(control, "min-h-[84px] py-2.5 leading-relaxed", className)} {...p} />;
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return (
    <select
      ref={ref}
      className={cn(
        control,
        "h-10 appearance-none bg-[length:16px] bg-[position:right_10px_center] bg-no-repeat pe-9",
        "bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%235b6966%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')]",
        className,
      )}
      {...p}
    >
      {children}
    </select>
  );
});

/** Label + control + hint/error, with the ids wired for screen readers. */
export function Field({
  label,
  hint,
  error,
  counter,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  counter?: { value: number; max: number; ideal?: [number, number] };
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  const tone = counter ? (counter.value > counter.max ? "text-danger" : counter.ideal && (counter.value < counter.ideal[0] || counter.value > counter.ideal[1]) && counter.value > 0 ? "text-warning" : "text-muted") : "";
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[12.5px] font-medium text-body">
          {label}
        </label>
        {counter ? (
          <span className={cn("font-mono text-[11px] tabular-nums", tone)}>
            {counter.value}/{counter.max}
          </span>
        ) : null}
      </div>
      {children({ id, ...(error ? { "aria-invalid": true } : {}), ...(describedBy ? { "aria-describedby": describedBy } : {}) })}
      {error ? (
        <p id={`${id}-err`} className="text-[12px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-[13px] text-body", disabled && "cursor-not-allowed opacity-60")}>
      <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
