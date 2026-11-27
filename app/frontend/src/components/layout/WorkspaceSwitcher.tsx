"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, Settings2 } from "lucide-react";

import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";

/** The workspace pill in the sidebar; opens a list of your workspaces to switch between. */
export function WorkspaceSwitcher({ ws, mini, onNavigate }: { ws: string; mini: boolean; onNavigate: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useApi(() => api.workspaces(), []);
  const current = list.data?.find((w) => w.slug === ws);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const go = () => { setOpen(false); onNavigate(); };
  return (
    <div ref={box} className={cx("relative mt-4", mini ? "mx-3 lg:mx-auto" : "mx-3")}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu"
        aria-label={`Workspace ${current?.name ?? ws}. Switch workspace`}
        className={cx("flex w-full items-center gap-2.5 rounded-xl border border-nav-line bg-nav-hover py-2 text-left transition-colors hover:border-nav-muted/40",
          mini ? "px-3 lg:size-11 lg:justify-center lg:p-0" : "px-3")}>
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-bold uppercase text-accent-fg">{(current?.name ?? ws).slice(0, 1)}</span>
        <span className={cx("min-w-0 flex-1", mini && "lg:hidden")}>
          <span className="block truncate text-sm font-medium">{current?.name ?? ws}</span>
          <span className="block truncate text-[11px] text-nav-muted">{current ? (current.flagsmith === "own account" ? "Own Flagsmith account" : "Server's Flagsmith account") : "Workspace"}</span>
        </span>
        <ChevronsUpDown size={14} aria-hidden className={cx("shrink-0 text-nav-muted", mini && "lg:hidden")} />
      </button>
      {open && (
        <div role="menu" aria-label="Workspaces"
          className={cx("absolute z-50 w-64 rounded-xl border border-border bg-surface p-1.5 text-fg shadow-2", mini ? "left-0 top-full mt-2 lg:left-full lg:top-0 lg:ml-3 lg:mt-0" : "left-0 top-full mt-2")}>
          <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle">Your workspaces</div>
          {(list.data ?? []).map((w) => (
            <Link key={w.slug} role="menuitem" href={`/w/${w.slug}/overview`} onClick={go}
              className={cx("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2", w.slug === ws && "bg-accent-soft")}>
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-accent text-xs font-bold uppercase text-accent-fg">{w.name.slice(0, 1)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate">{w.name}</span><span className="block truncate text-[11px] text-subtle">{w.role.replace(/_/g, " ")}</span></span>
              {w.slug === ws && <Check size={14} className="text-accent" aria-hidden />}
            </Link>
          ))}
          {list.error && <p className="px-2 py-1.5 text-xs text-subtle">Could not load workspaces.</p>}
          <div className="my-1 h-px bg-border" />
          <Link role="menuitem" href={`/w/${ws}/settings?tab=workspaces`} onClick={go} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-fg">
            <Settings2 size={14} aria-hidden /> Manage workspaces
          </Link>
        </div>
      )}
    </div>
  );
}
