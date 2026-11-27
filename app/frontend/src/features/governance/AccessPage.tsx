"use client";

import { Briefcase, Building2, Check, FileClock, Minus, Radio, ShieldCheck, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { LineTabs } from "@/components/ui/LineTabs";
import { Button, PageHeader } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";
import type { Member } from "@/types/api";

import { DirectoryView } from "./DirectoryView";
import { AddMemberDialog } from "./MemberDialogs";
import { usePeople, WhoCan } from "./people";
import { PeopleView, ROLE_ICON } from "./PeopleView";
import { ROLES, roleName, type HomeView } from "./roles";

type Tab = "people" | "roles" | "directory";
const VIEW: Record<HomeView, { label: string; icon: typeof Radio }> = {
  leadership: { label: "Leadership", icon: Briefcase }, oncall: { label: "On-call", icon: Radio },
};

function RolesView({ ws, myRole, people }: { ws: string; myRole: string | undefined; people: Member[] | null }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((r) => {
          const Icon = ROLE_ICON[r.id] ?? ShieldCheck;
          const mine = r.id === myRole;
          const count = people?.filter((p) => p.role === r.id).length;
          return (
            <article key={r.id} aria-label={`${r.name} role`}
              className={cx("flex flex-col rounded-2xl border bg-surface p-4 shadow-1", mine ? "border-accent shadow-[0_0_0_3px_var(--accent-soft)]" : "border-border")}>
              <header className="flex items-start gap-3">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><Icon size={17} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="flex items-center gap-2 font-semibold">{r.name}{mine && <span className="rounded-full bg-accent px-2 text-[11px] font-medium text-accent-fg">your role</span>}</h2>
                  <p className="text-xs text-muted">{r.summary} · {r.who}</p>
                </div>
              </header>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-subtle">Command center:</span>
                {r.home.map((h) => {
                  const V = VIEW[h];
                  return <span key={h} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 font-medium"><V.icon size={11} aria-hidden />{V.label}</span>;
                })}
              </div>
              <ul className="mt-3 space-y-1 text-sm">
                {r.can.map((c) => <li key={c} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-healthy" aria-label="can" />{c}</li>)}
              </ul>
              <ul className="mt-2 space-y-1 border-t border-border pt-2 text-sm text-muted">
                {r.cannot.map((c) => <li key={c} className="flex gap-2"><Minus size={14} className="mt-0.5 shrink-0 text-subtle" aria-label="cannot" />{c}</li>)}
              </ul>
              <p className="mt-auto pt-3 text-xs text-subtle">{count === undefined ? " " : `${count} ${count === 1 ? "person" : "people"}`}</p>
            </article>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-border bg-surface-2/50 px-5 py-3 text-sm text-muted">
        <span className="flex items-center gap-2"><ShieldCheck size={15} className="text-accent" aria-hidden /> Nobody approves their own backup, whatever their role.</span>
        <span className="flex items-center gap-2"><Users size={15} className="text-accent" aria-hidden /><span><WhoCan ws={ws} perm="action.approve" does="approve backups" /></span></span>
        <span className="flex items-center gap-2"><FileClock size={15} className="text-accent" aria-hidden /> Every role change is in the activity log.</span>
      </div>
    </div>
  );
}

export function AccessPage({ ws }: { ws: string }) {
  const me = useApi(() => api.me(ws), [ws]);
  const people = usePeople(ws);
  const [tab, setTabState] = useState<Tab>("people");
  const [adding, setAdding] = useState(false);
  const admin = Boolean(me.data?.permissions.includes("workspace.admin"));
  // Only admins see the directory; others never request it.
  const directory = useApi(() => (admin ? api.directory(ws) : Promise.resolve(null)), [ws, admin]);
  const synced = directory.data?.connected ? directory.data.provider_name ?? "your company directory" : null;
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open the tab named in the link
    if (t === "roles" || t === "directory") setTabState(t);
  }, []);
  const shown: Tab = tab === "directory" && me.data && !admin ? "people" : tab;
  const setTab = (t: Tab) => {
    setTabState(t);
    history.replaceState(null, "", t === "people" ? `/w/${ws}/access` : `/w/${ws}/access?tab=${t}`);
  };

  return (
    <div>
      <PageHeader title="Team & access"
        description={admin ? "Everyone in this workspace and what their role lets them do. Sync them from Entra ID, Okta or Google Workspace, or add people by hand."
          : "Everyone in this workspace and what each role does."}
        meta={me.data ? <>You are signed in as <b className="font-medium text-muted">{me.data.user.display_name}</b>, {roleName(me.data.role)}{me.data.user.break_glass ? " (break-glass, every use is audited)" : ""}.</> : undefined}
        actions={admin ? <Button variant="primary" onClick={() => setAdding(true)}><UserPlus size={15} aria-hidden /> Add person</Button> : undefined} />
      <LineTabs<Tab> label="Team and access" value={shown} onChange={setTab} className="mb-5"
        tabs={[{ id: "people", label: "People", icon: Users, count: people.data?.length }, { id: "roles", label: "Roles", icon: ShieldCheck },
          ...(admin ? [{ id: "directory" as const, label: "Directory", icon: Building2 }] : [])]} />
      {shown === "people" && <PeopleView ws={ws} admin={admin} people={people} synced={synced} />}
      {shown === "roles" && <RolesView ws={ws} myRole={me.data?.role} people={people.data} />}
      {shown === "directory" && admin && directory.data !== undefined && <DirectoryView ws={ws} state={{ ...directory, data: directory.data }} onPeopleChanged={people.reload} />}
      {adding && <AddMemberDialog ws={ws} synced={synced} onClose={() => setAdding(false)} onAdded={people.reload} />}
    </div>
  );
}
