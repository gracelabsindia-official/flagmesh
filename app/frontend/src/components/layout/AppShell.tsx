"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { signOut } from "@/app/login/actions";
import { Assistant } from "@/features/assistant/Assistant";
import { LiveEventsProvider, LivePill, NotificationBell } from "@/features/live/LiveEvents";
import { ReadOnlyBanner } from "@/features/auth/ReadOnlyBanner";
import { JoinSlackBanner } from "@/features/slack/JoinSlackBanner";
import { cx } from "@/lib/cx";

import { CommandPalette } from "./CommandPalette";
import { LogoMark } from "./Logo";
import { useApi } from "@/hooks/useApi";
import { api } from "@/services/api";

import { NAV, navFor } from "./nav";
import { SignedInAs } from "./SignedInAs";
import { ThemeToggle } from "./ThemeToggle";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

// Pages kept out of the sidebar light up the item they belong to.
const PARENT: Record<string, string> = {
  connections: "settings", vendors: "insights", outages: "insights", "blast-radius": "graph", "flag-changes": "features", playbooks: "features", evidence: "incidents",
};

/** Hover or focus label for the collapsed rail. */
function Tip({ children }: { children: ReactNode }) {
  return (
    <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md bg-nav px-2 py-1 text-xs font-medium text-nav-fg shadow-2 ring-1 ring-nav-line group-hover:block group-focus-visible:block">
      {children}
    </span>
  );
}

export function AppShell({ ws, children }: { ws: string; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("fm-nav"); } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the rail width after hydration
    if (saved === "collapsed") setCollapsed(true);
  }, []);
  const toggle = () => setCollapsed((c) => {
    try { localStorage.setItem("fm-nav", c ? "expanded" : "collapsed"); } catch { /* ignore */ }
    return !c;
  });
  // Collapsing only applies to the desktop rail; the mobile drawer always shows labels.
  const mini = collapsed && !open;
  // Each role gets its own sidebar (rbac.py decides what they can do; this keeps the view focused).
  const me = useApi(() => api.me(ws), [ws]);
  const shown = navFor(me.data?.role, me.data?.permissions).filter((n) => !n.hidden);
  const groups = [...new Set(shown.map((n) => n.group))];
  const current = NAV.find((n) => pathname.startsWith(`/w/${ws}/${n.slug}`));

  const link = (n: (typeof NAV)[number]) => {
    const href = `/w/${ws}/${n.slug}`;
    const active = pathname === href || pathname.startsWith(`${href}/`) || (current ? PARENT[current.slug] === n.slug : false);
    return (
      <li key={n.slug}>
        <Link href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} aria-label={mini ? n.label : undefined}
          className={cx("group relative flex h-9 items-center gap-2.5 rounded-lg text-sm transition-colors",
            mini ? "lg:justify-center lg:px-0" : "", "px-2.5",
            active ? "bg-nav-active font-medium text-nav-fg" : "text-nav-muted hover:bg-nav-hover hover:text-nav-fg")}>
          {active && <span aria-hidden className="absolute -left-2 top-1.5 h-6 w-1 rounded-r-full bg-accent" />}
          <n.icon size={mini ? 18 : 16} aria-hidden className={cx("shrink-0", active && "text-accent")} />
          <span className={cx("truncate", mini && "lg:hidden")}>{n.label}</span>
          {mini && <Tip>{n.label}</Tip>}
        </Link>
      </li>
    );
  };

  return (
    <LiveEventsProvider ws={ws}>
    <div className="flex min-h-screen">
      <aside className={cx(
        "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-nav-line bg-nav text-nav-fg transition-[transform,width] duration-200 lg:translate-x-0",
        mini && "lg:w-[72px]",
        open ? "translate-x-0" : "-translate-x-full",
      )}>
        <div className={cx("flex h-16 items-center gap-2.5 border-b border-nav-line", mini ? "px-5 lg:justify-center lg:px-0" : "px-5")}>
          {mini ? (
            // Collapsed: the logo is the expand button, in the same place as the collapse button.
            <button type="button" onClick={toggle} aria-label="Expand sidebar"
              className="group relative hidden size-10 items-center justify-center rounded-lg hover:bg-nav-hover lg:inline-flex">
              <span className="group-hover:hidden group-focus-visible:hidden"><LogoMark size={28} /></span>
              <PanelLeftOpen size={18} aria-hidden className="hidden text-nav-fg group-hover:block group-focus-visible:block" />
              <Tip>Expand sidebar</Tip>
            </button>
          ) : null}
          <span className={cx(mini && "lg:hidden")}><LogoMark size={28} /></span>
          <span className={cx("flex-1 text-[1.0625rem] font-bold tracking-tight", mini && "lg:hidden")}>FlagMesh</span>
          {!mini && (
            <button type="button" onClick={toggle} aria-label="Collapse sidebar" title="Collapse sidebar"
              className="hidden rounded-md p-1.5 text-nav-muted hover:bg-nav-hover hover:text-nav-fg lg:inline-flex">
              <PanelLeftClose size={16} aria-hidden />
            </button>
          )}
        </div>
        <WorkspaceSwitcher ws={ws} mini={mini} onNavigate={() => setOpen(false)} />
        <nav aria-label="Primary" className={cx("flex flex-1 flex-col gap-5 px-3 py-4", mini ? "lg:gap-3 lg:overflow-visible" : "overflow-y-auto")}>
          {groups.map((g, i) => {
            const items = shown.filter((n) => n.group === g);
            return (
              <div key={g}>
                {/* The first group (Command center, Reliability) needs no heading. */}
                {i > 0 && <div className={cx("px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-nav-muted/80", mini && "lg:hidden")}>{g}</div>}
                {mini && i > 0 && <div aria-hidden className="mx-auto mb-2 hidden h-px w-6 bg-nav-line lg:block" />}
                <ul className="space-y-0.5">{items.map(link)}</ul>
              </div>
            );
          })}
        </nav>
        <SignedInAs ws={ws} mini={mini} />
        <div className={cx("flex items-center justify-between gap-2 border-t border-nav-line px-4 py-3", mini && "lg:flex-col lg:px-2")}>
          <span className={cx(mini && "lg:hidden")}><ThemeToggle onDark /></span>
          <form action={signOut}>
            <button type="submit" aria-label="Sign out" className="group relative inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-nav-muted hover:bg-nav-hover hover:text-nav-fg">
              <LogOut size={13} aria-hidden /><span className={cx(mini && "lg:hidden")}>Sign out</span>
              {mini && <Tip>Sign out</Tip>}
            </button>
          </form>
        </div>
      </aside>
      {open && <button aria-label="Close navigation" className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className={cx("flex min-w-0 flex-1 flex-col transition-[padding] duration-200", collapsed ? "lg:pl-[72px]" : "lg:pl-64")}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur-md lg:px-10">
          <button aria-label="Open navigation" onClick={() => setOpen(true)} className="rounded-lg p-1.5 hover:bg-surface-2 lg:hidden">
            <Menu size={20} />
          </button>
          <span className="hidden min-w-0 text-sm text-muted xl:inline">{current ? <>{current.group} <span className="text-subtle">/</span> <span className="font-medium text-fg">{current.label}</span></> : null}</span>
          <div className="flex min-w-0 flex-1 justify-center"><CommandPalette ws={ws} /></div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex"><LivePill /></span>
            <NotificationBell ws={ws} />
            <Assistant ws={ws} />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-6 pt-6 lg:px-10">{me.data?.workspace.read_only && <ReadOnlyBanner />}<Suspense fallback={null}><JoinSlackBanner ws={ws} /></Suspense>{children}</main>
      </div>
    </div>
    </LiveEventsProvider>
  );
}
