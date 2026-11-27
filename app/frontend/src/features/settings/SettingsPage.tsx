"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Bot, Boxes, Building2, Cable, Clock3, KeyRound, Layers, MessageSquare, Monitor, Moon, Palette, ShieldCheck, Sun, Users, UserX, type LucideIcon,
} from "lucide-react";

import { LineTabs } from "@/components/ui/LineTabs";
import { Mono, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, LoadingState } from "@/components/ui/states";
import { AssistantSettings } from "@/features/assistant/AssistantSettings";
import { ConnectionsPanel } from "@/features/connections/ConnectionsPanel";
import { SlackSettings } from "@/features/settings/SlackSettings";
import { WorkspacesPanel } from "@/features/settings/WorkspacesPanel";
import { SsoSettings } from "@/features/settings/SsoSettings";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";

type Tab = "connections" | "workspaces" | "general" | "sign-in" | "slack" | "assistant" | "appearance";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "connections", label: "Connections", icon: Cable },
  { id: "general", label: "General", icon: Building2 },
  { id: "workspaces", label: "Workspaces", icon: Boxes },
  { id: "sign-in", label: "Sign-in", icon: KeyRound },
  { id: "slack", label: "Slack approvals", icon: MessageSquare },
  { id: "assistant", label: "AI assistant", icon: Bot },
  { id: "appearance", label: "Appearance", icon: Palette },
];
// Set up by admins (the server also refuses these to other roles). Other roles never see them.
const ADMIN_TABS = new Set<Tab>(["connections", "sign-in", "slack", "assistant"]);

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface shadow-1">
      <header className="border-b border-border px-5 py-4">
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Policy({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: ReactNode; note: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/50 p-4">
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-accent-soft text-accent"><Icon size={16} aria-hidden /></span>
        {label}
      </div>
      <div className="tnum mt-3 text-xl font-semibold">{value}</div>
      <p className="mt-1 text-xs text-subtle">{note}</p>
    </div>
  );
}

function General({ ws }: { ws: string }) {
  const me = useApi(() => api.me(ws), [ws]);
  return (
    <AsyncBlock state={me}>
      {(m) => (
        <div className="space-y-5">
          <Card title="Workspace" hint="Identifies this workspace in URLs, tokens and the audit log.">
            <dl className="grid gap-4 sm:grid-cols-3">
              <div><dt className="text-xs text-subtle">Name</dt><dd className="mt-1 font-medium">{m.workspace.name}</dd></div>
              <div><dt className="text-xs text-subtle">Slug</dt><dd className="mt-1"><Mono>{m.workspace.slug}</Mono></dd></div>
              <div><dt className="text-xs text-subtle">Your role</dt><dd className="mt-1 font-medium capitalize">{m.role.replace(/_/g, " ")}</dd></div>
            </dl>
          </Card>
          <Card title="Change safety policy" hint="Guards on every flag change FlagMesh applies. Enforced by the server.">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Policy icon={Users} label="Approvals required" value={m.workspace.required_approvals} note="from someone other than the requester" />
              <Policy icon={UserX} label="Self-approval" value="Never" note="whatever the requester's role" />
              <Policy icon={Layers} label="Changes per request" value="Up to 25" note="larger plans must be split" />
              <Policy icon={Clock3} label="Stale dependency" value="90 days" note="unconfirmed links are flagged" />
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs text-subtle"><ShieldCheck size={14} aria-hidden /> Every proposal is dry-run against live Flagsmith state and verified by reading it back after it is applied.</p>
          </Card>
        </div>
      )}
    </AsyncBlock>
  );
}

type Mode = "light" | "dark" | "system";

function applyTheme(m: Mode) {
  const dark = m === "dark" || (m === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function Appearance() {
  const [mode, setMode] = useState<Mode>("light");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("fm-theme") as Mode | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync with the stored preference after hydration
      if (saved) setMode(saved);
    } catch { /* storage unavailable */ }
  }, []);
  const choose = (m: Mode) => {
    setMode(m);
    applyTheme(m);
    try { localStorage.setItem("fm-theme", m); } catch { /* ignore */ }
  };
  const opts: { m: Mode; icon: LucideIcon; label: string; note: string }[] = [
    { m: "light", icon: Sun, label: "Light", note: "Recommended" },
    { m: "dark", icon: Moon, label: "Dark", note: "For low-light rooms" },
    { m: "system", icon: Monitor, label: "System", note: "Follow your device" },
  ];
  return (
    <Card title="Theme" hint="Stored in this browser only.">
      <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
        {opts.map((o) => (
          <button key={o.m} type="button" role="radio" aria-checked={mode === o.m} onClick={() => choose(o.m)}
            className={cx("flex items-center gap-3 rounded-xl border p-4 text-left transition-all",
              mode === o.m ? "border-accent shadow-[0_0_0_3px_var(--accent-soft)]" : "border-border hover:border-border-strong")}>
            <span className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-2"><o.icon size={18} aria-hidden /></span>
            <span><span className="block font-medium">{o.label}</span><span className="text-xs text-subtle">{o.note}</span></span>
          </button>
        ))}
      </div>
    </Card>
  );
}

export function SettingsPage({ ws, initialTab = "connections" }: { ws: string; initialTab?: Tab }) {
  const [tab, setTabState] = useState<Tab>(initialTab);
  const me = useApi(() => api.me(ws), [ws]);
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab") as Tab | null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open the tab named in the link
    if (t && TABS.some((x) => x.id === t)) setTabState(t);
  }, []);
  const setTab = (t: Tab) => {
    setTabState(t);
    const base = `/w/${ws}/settings`;
    history.replaceState(null, "", t === "connections" ? base : `${base}?tab=${t}`);
  };
  const admin = Boolean(me.data?.permissions.includes("workspace.admin"));
  const tabs = me.data && !admin ? TABS.filter((t) => !ADMIN_TABS.has(t.id)) : TABS;
  // A link to an admin section quietly lands other roles on General.
  const shown: Tab | null = !ADMIN_TABS.has(tab) ? tab : !me.data ? null : admin ? tab : "general";
  return (
    <div>
      <PageHeader title="Settings"
        description={admin || !me.data ? "Connections and the Flagsmith account, workspaces, rules, sign-in, Slack approvals, the AI assistant and appearance."
          : "This workspace and its safety rules, the workspaces you belong to, and how FlagMesh looks for you."} />
      <LineTabs label="Settings sections" value={shown ?? tab} onChange={setTab} tabs={tabs} className="mb-6" />
      <div>
        <div className="min-w-0">
          {shown === null && <LoadingState />}
          {shown === "connections" && <ConnectionsPanel ws={ws} openTab={(t) => setTab(t as Tab)} />}
          {shown === "workspaces" && <WorkspacesPanel ws={ws} admin={admin} />}
          {shown === "general" && <General ws={ws} />}
          {shown === "sign-in" && <SsoSettings ws={ws} />}
          {shown === "slack" && <SlackSettings ws={ws} />}
          {shown === "assistant" && <AssistantSettings ws={ws} />}
          {shown === "appearance" && <Appearance />}
        </div>
      </div>
    </div>
  );
}
