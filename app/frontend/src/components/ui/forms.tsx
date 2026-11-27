"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ComponentProps, type ReactNode, type SelectHTMLAttributes,
  type TextareaHTMLAttributes } from "react";

import { cx } from "@/lib/cx";

const control = "w-full rounded-md border border-border bg-surface px-2.5 text-sm text-fg placeholder:text-subtle hover:border-border-strong";

export function Field({ label, hint, children, htmlFor }: {
  label: string; hint?: ReactNode; children: ReactNode; htmlFor: string;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-muted">{label}</label>
      {children}
      {hint && <p className="text-xs text-subtle">{hint}</p>}
    </div>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cx(control, "h-8", props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(control, "h-8 pr-7", props.className)} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(control, "min-h-20 py-2", props.className)} />;
}

/** Native <dialog> for focus trapping and Escape handling without extra libraries. */
export function Dialog({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="dialog-title"
      className={cx("fm-dialog m-auto w-[calc(100%-2rem)] rounded-2xl border border-border bg-surface p-0 text-fg shadow-2",
        wide ? "max-w-3xl" : "max-w-lg")}>
      <header className="flex items-center justify-between border-b border-border px-5 py-4">
        <h2 id="dialog-title" className="text-base font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close dialog"
          className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-fg"><X size={16} /></button>
      </header>
      <div className="max-h-[70vh] overflow-y-auto px-5 py-5">{children}</div>
      {footer && <footer className="flex justify-end gap-2 border-t border-border px-5 py-3.5">{footer}</footer>}
    </dialog>
  );
}
