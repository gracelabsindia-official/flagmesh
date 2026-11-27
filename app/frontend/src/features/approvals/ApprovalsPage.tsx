"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Flag, RotateCcw, ShieldAlert, UserCheck } from "lucide-react";

import { RequestStatusBadge } from "@/components/ui/badges";
import { SearchBox, TimeSelect, withinRange, matchesText, type TimeRange } from "@/components/ui/filters";
import { Select } from "@/components/ui/forms";
import { Drawer, LineTabs } from "@/components/ui/LineTabs";
import { Pager, usePager } from "@/components/ui/pager";
import { PageHeader, Toolbar } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { absTime, relTime } from "@/lib/format";
import { api } from "@/services/api";
import { nameOf, usePeople } from "@/features/governance/people";
import type { ActionRequest, Incident, Member, RequestStatus } from "@/types/api";

import { ActionRequestList } from "../incidents/ActionRequestList";
import { ChangePreview } from "./ChangePreview";

type View = "waiting" | "running" | "done" | "stopped" | "all";
const GROUP: Record<Exclude<View, "all">, RequestStatus[]> = {
  waiting: ["proposed"], running: ["approved", "queued", "executing"], done: ["succeeded", "dry_run_complete"],
  stopped: ["rejected", "failed", "cancelled"],
};
const RAIL: Record<Exclude<View, "all">, string> = { waiting: "bg-accent", running: "bg-degraded", done: "bg-healthy", stopped: "bg-unavailable" };
const groupOf = (s: RequestStatus) => (Object.keys(GROUP) as (keyof typeof GROUP)[]).find((g) => GROUP[g].includes(s)) ?? "stopped";

function RequestTile({ r, incident, people, meId, onOpen }: {
  r: ActionRequest; incident?: Incident; people: Member[] | null; meId?: string; onOpen: () => void;
}) {
  const yes = r.approvals.filter((a) => a.decision === "approve").length;
  const Kind = r.kind === "recovery" ? RotateCcw : ShieldAlert;
  return (
    <button type="button" onClick={onOpen}
      className="relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-border bg-surface p-4 pl-5 text-left shadow-1 transition hover:-translate-y-0.5 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-accent">
      <span aria-hidden className={cx("absolute inset-y-0 left-0 w-1", RAIL[groupOf(r.status)])} />
      <span className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Kind size={17} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold leading-snug">{incident?.title ?? "Incident"}</span>
          <span className="mt-0.5 block text-xs text-subtle" title={absTime(r.created_at)}>
            {r.kind === "recovery" ? "Recovery" : "Backups"} · {relTime(r.created_at)}
          </span>
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <RequestStatusBadge status={r.status} />
        {r.dry_run && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">dry run</span>}
      </span>
      <span className="grid grid-cols-3 gap-2 text-xs">
        <span><span className="block text-subtle">Flags</span><span className="inline-flex items-center gap-1 font-medium"><Flag size={12} aria-hidden />{r.items.length}</span></span>
        <span><span className="block text-subtle">Approvals</span><span className="inline-flex items-center gap-1 font-medium"><UserCheck size={12} aria-hidden />{yes}/{r.required_approvals}</span></span>
        <span className="min-w-0"><span className="block text-subtle">Asked by</span><span className="block truncate font-medium">{nameOf(people, r.requested_by, meId)}</span></span>
      </span>
      <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">Review and preview <ArrowRight size={13} aria-hidden /></span>
    </button>
  );
}

export function ApprovalsPage({ ws }: { ws: string }) {
  const reqs = useApi(() => api.actionRequests(ws), [ws], { pollMs: 5000 });
  const incidents = useApi(() => api.incidents(ws), [ws], { pollMs: 15000 });
  const features = useApi(() => api.features(ws), [ws]);
  const me = useApi(() => api.me(ws), [ws]);
  const people = usePeople(ws).data ?? null;
  const [view, setView] = useState<View>("waiting");
  const [kind, setKind] = useState<"all" | "mitigation" | "recovery">("all");
  const [range, setRange] = useState<TimeRange>("30d");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const byId = useMemo(() => new Map((incidents.data ?? []).map((i) => [i.id, i])), [incidents.data]);
  const all = reqs.data ?? [];
  const base = all.filter((r) => (kind === "all" || r.kind === kind) && withinRange(r.created_at, range)
    && matchesText(q, byId.get(r.incident_id)?.title, r.reason, ...r.items.map((i) => i.flagsmith_feature_name)));
  const count = (v: View) => (reqs.data ? base.filter((r) => v === "all" || GROUP[v].includes(r.status)).length : undefined);
  const rows = base.filter((r) => view === "all" || GROUP[view].includes(r.status));
  const pager = usePager(rows, 9);
  const open = all.find((r) => r.id === openId) ?? null;
  const openIncident = open ? byId.get(open.incident_id) : undefined;

  return (
    <div>
      <PageHeader title="Approvals"
        description="Engineers propose, incident commanders approve; nobody approves their own change. Open a request to preview what it does, then approve here or in Slack; the worker applies it through Flagsmith and reads each flag back." />
      <LineTabs<View> className="mb-3" label="Approval status" value={view} onChange={setView} tabs={[
        { id: "waiting", label: "Waiting for you", count: count("waiting") }, { id: "running", label: "Applying", count: count("running") },
        { id: "done", label: "Done", count: count("done") }, { id: "stopped", label: "Rejected or failed", count: count("stopped") },
        { id: "all", label: "All", count: count("all") },
      ]} />
      <Toolbar className="mb-4 flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Search incident, reason or flag" />
        <Select aria-label="Request kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="w-52!">
          <option value="all">Backups and recovery</option><option value="mitigation">Backups only</option><option value="recovery">Recovery only</option>
        </Select>
        <TimeSelect value={range} onChange={setRange} />
      </Toolbar>
      <AsyncBlock state={reqs}>
        {() => rows.length === 0
          ? <EmptyState title={view === "waiting" ? "Nothing is waiting for a decision" : "No requests match these filters"}>Widen the time range or clear the search.</EmptyState>
          : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {pager.slice.map((r) => <RequestTile key={r.id} r={r} incident={byId.get(r.incident_id)} people={people} meId={me.data?.user.id} onOpen={() => setOpenId(r.id)} />)}
              </div>
              <Pager {...pager} noun="requests" />
            </>
          )}
      </AsyncBlock>
      <Drawer open={open !== null} onClose={() => setOpenId(null)} title={openIncident?.title ?? "Approval"}
        subtitle={open && <>{open.kind === "recovery" ? "Recovery" : "Backups"} · asked {relTime(open.created_at)} · <Link className="text-accent hover:underline" href={`/w/${ws}/incidents/${open.incident_id}`}>Open incident</Link></>}>
        {open && (
          <div className="space-y-4">
            <ChangePreview services={openIncident?.resource_keys ?? []} items={open.items} features={features.data ?? null} recovery={open.kind === "recovery"} />
            {me.data && <ActionRequestList ws={ws} requests={[open]} all={all} me={me.data} onChange={reqs.reload} />}
          </div>
        )}
      </Drawer>
    </div>
  );
}
