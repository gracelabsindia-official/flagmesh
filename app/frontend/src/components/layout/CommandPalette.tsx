"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";

import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";

import { navFor } from "./nav";

/** Ctrl/⌘ + K: jump to any page by typing a few letters. Fits without scrolling. */
export function CommandPalette({ ws }: { ws: string }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const me = useApi(() => api.me(ws), [ws]);
  const perms = me.data?.permissions;
  const t = q.trim().toLowerCase();
  const role = me.data?.role;
  const items = useMemo(() => navFor(role, perms).filter((n) => (!t || `${n.label} ${n.group} ${n.hint ?? ""}`.toLowerCase().includes(t))), [t, role, perms]);

  const open = () => { setQ(""); setActive(0); ref.current?.showModal(); };
  const go = (slug: string) => { ref.current?.close(); router.push(`/w/${ws}/${slug}`); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = [...new Set(items.map((n) => n.group))];
  return (
    <>
      <button type="button" onClick={open} aria-label="Search pages"
        className="inline-flex h-9 w-full max-w-sm items-center gap-2 rounded-xl border border-border bg-surface px-3 text-sm text-subtle shadow-1 hover:border-border-strong hover:text-fg">
        <Search size={15} aria-hidden /><span className="flex-1 text-left">Jump to…</span>
        <kbd className="hidden rounded border border-border px-1.5 font-mono text-[11px] sm:inline">Ctrl K</kbd>
      </button>
      <dialog ref={ref} aria-label="Jump to a page" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
        className="fm-dialog m-auto mt-[10vh] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-2xl border border-border bg-surface p-0 text-fg shadow-2">
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Search size={16} className="shrink-0 text-subtle" aria-hidden />
          <input autoFocus value={q} placeholder="Search pages…" aria-label="Search pages"
            onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === "Enter" && items[active]) go(items[active].slug);
            }}
            className="fm-bare-input h-12 min-w-0 flex-1 bg-transparent text-sm" />
          <kbd className="rounded border border-border px-1.5 font-mono text-[11px] text-subtle">Esc</kbd>
        </div>
        <div role="listbox" aria-label="Pages" className="grid max-h-[70vh] gap-x-4 gap-y-3 overflow-y-auto p-3 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g} role="group" aria-label={g}>
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle">{g}</div>
              {items.filter((n) => n.group === g).map((n) => {
                const i = items.indexOf(n);
                return (
                  <button key={n.slug} type="button" role="option" aria-selected={i === active} onClick={() => go(n.slug)} onMouseEnter={() => setActive(i)}
                    title={n.hint} className={cx("flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm", i === active ? "bg-accent-soft text-fg" : "text-muted hover:bg-surface-2")}>
                    <n.icon size={15} aria-hidden className={i === active ? "text-accent" : "text-subtle"} />
                    <span className="min-w-0 flex-1 truncate">{n.label}{t && n.hint ? <span className="ml-2 text-xs text-subtle">{n.hint}</span> : null}</span>
                    {i === active && <CornerDownLeft size={13} className="shrink-0 text-subtle" aria-hidden />}
                  </button>
                );
              })}
            </div>
          ))}
          {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted sm:col-span-2">No page matches &quot;{q}&quot;.</p>}
        </div>
      </dialog>
    </>
  );
}
