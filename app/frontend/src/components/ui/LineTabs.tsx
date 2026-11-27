"use client";

import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

import { cx } from "@/lib/cx";

/** Page-level navigation: plain labels over a hairline, underline under the active one. */
export function LineTabs<T extends string>({ value, onChange, tabs, label, className }: {
  value: T; onChange: (v: T) => void; label: string; className?: string;
  tabs: { id: T; label: string; icon?: LucideIcon; count?: number }[];
}) {
  return (
    <div className={cx("border-b border-border", className)}>
    <div role="tablist" aria-label={label} className="fm-noscrollbar flex gap-6 overflow-x-auto overflow-y-hidden">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx("relative inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-medium transition-colors",
            value === t.id ? "text-fg" : "text-subtle hover:text-muted")}>
          {t.icon && <t.icon size={14} aria-hidden />}
          {t.label}
          {t.count !== undefined && <span className="tnum rounded-full bg-surface-2 px-1.5 text-[11px] text-muted">{t.count}</span>}
          {value === t.id && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-accent" />}
        </button>
      ))}
    </div>
    </div>
  );
}

/** Detail panel that slides over from the right. Closes on Escape or the close button. */
export function Drawer({ open, onClose, title, subtitle, icon, children, footer }: {
  open: boolean; onClose: () => void; title: string; subtitle?: ReactNode; icon?: ReactNode; children: ReactNode; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="drawer-title"
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="fm-drawer m-0 ml-auto h-dvh max-h-dvh w-full max-w-xl border-l border-border bg-surface p-0 text-fg shadow-2">
      <div className="flex h-full flex-col">
        <header className="flex items-start gap-3 border-b border-border px-6 py-5">
          {icon}
          <div className="min-w-0 flex-1">
            <h2 id="drawer-title" className="text-lg font-semibold leading-tight">{title}</h2>
            {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-subtle hover:bg-surface-2 hover:text-fg"><X size={18} /></button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5 text-sm">{children}</div>
        {footer && <footer className="flex flex-wrap items-center gap-2 border-t border-border px-6 py-4">{footer}</footer>}
      </div>
    </dialog>
  );
}
