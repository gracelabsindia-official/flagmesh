import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

import { cx } from "@/lib/cx";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent-hover border-transparent",
  secondary: "bg-surface text-fg border-border hover:bg-surface-2",
  ghost: "bg-transparent text-muted border-transparent hover:bg-surface-2 hover:text-fg",
  danger: "bg-unavailable text-white border-transparent hover:opacity-90",
};

export function Button({
  variant = "secondary", size = "md", className, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-xs" : "h-9 px-3.5 text-sm",
        VARIANTS[variant], className,
      )}
      {...rest}
    />
  );
}

export function Panel({ title, actions, children, className, padded = true }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean;
}) {
  return (
    <section className={cx("min-w-0 rounded-2xl border border-border bg-surface shadow-1", className)}>
      {(title || actions) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-5 py-2.5">
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? "p-5" : undefined}>{children}</div>
    </section>
  );
}

/** One compact line: title, a "?" that opens the explanation, and the page's actions. */
export function PageHeader({ title, description, help, actions, meta }: {
  title: string; description?: ReactNode; help?: ReactNode; actions?: ReactNode; meta?: ReactNode;
}) {
  const about = help ?? description;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="text-[1.35rem] font-semibold leading-tight tracking-tight text-fg">{title}</h1>
        {(about || meta) && (
          <details className="group relative">
            <summary aria-label={`About ${title}`} className="grid size-6 cursor-pointer list-none place-items-center rounded-full border border-border text-[11px] font-semibold text-subtle hover:border-border-strong hover:text-fg [&::-webkit-details-marker]:hidden">?</summary>
            <div className="absolute left-0 top-8 z-30 w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface p-3 text-sm text-muted shadow-2">
              {about}
              {meta && <div className="mt-2 text-xs text-subtle">{meta}</div>}
            </div>
          </details>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cx("font-mono text-[12px] text-fg", className)}>{children}</code>;
}

export function KeyValue({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(96px,max-content)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-subtle">{k}</dt>
          <dd className="min-w-0 text-fg [overflow-wrap:anywhere]">{v ?? <span className="text-subtle">-</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, hint, tone }: {
  label: string; value: ReactNode; hint?: ReactNode; tone?: "critical" | "warning" | "neutral";
}) {
  const toneClass = tone === "critical" ? "text-unavailable" : tone === "warning" ? "text-degraded" : "text-fg";
  return (
    <div className="rounded-lg border border-border bg-surface px-5 py-4 shadow-1">
      <div className="text-xs text-subtle">{label}</div>
      <div className={cx("tnum mt-1 text-2xl font-semibold", toneClass)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Toolbar({ children, className }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("mb-3 flex flex-wrap items-center gap-2", className)}>{children}</div>;
}
