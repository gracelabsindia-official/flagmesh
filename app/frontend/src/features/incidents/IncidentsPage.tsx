"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, Siren } from "lucide-react";

import { IncidentStateBadge, SeverityBadge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { LineTabs } from "@/components/ui/LineTabs";
import { Pager, usePager } from "@/components/ui/pager";
import { SearchBox, TimeSelect, matchesText, withinRange, type TimeRange } from "@/components/ui/filters";
import { Select } from "@/components/ui/forms";
import { Button, PageHeader, Toolbar } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { absTime, relTime } from "@/lib/format";
import { SOURCE_LOGO } from "@/lib/logos";
import { api } from "@/services/api";
import type { Incident, IncidentState, Severity } from "@/types/api";

import { DeclareIncidentDialog } from "./DeclareIncidentDialog";

type Filter = "open" | IncidentState | "all";
const OPEN: IncidentState[] = ["alert", "suspected", "confirmed"];
const RAIL: Record<Severity, string> = { info: "bg-border-strong", critical: "bg-unavailable", high: "bg-unavailable/70", medium: "bg-degraded", low: "bg-unknown" };
const match = (f: Filter) => (i: Incident) => f === "all" ? true : f === "open" ? OPEN.includes(i.state) : i.state === f;

function IncidentCard({ ws, i }: { ws: string; i: Incident }) {
  const logo = SOURCE_LOGO[i.source.toLowerCase()];
  return (
    <Link href={`/w/${ws}/incidents/${i.id}`}
      className="relative flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl border border-border bg-surface p-4 pl-5 shadow-1 transition hover:-translate-y-0.5 hover:border-border-strong">
      <span aria-hidden className={cx("absolute inset-y-0 left-0 w-1", RAIL[i.severity])} />
      <span className="flex items-start gap-3">
        <BrandTile size="sm" logo={logo} icon={logo ? undefined : Siren} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold leading-snug">{i.title}</span>
          <span className="mt-0.5 block text-xs text-subtle" title={absTime(i.detected_at)}>{i.source} · {relTime(i.detected_at)}</span>
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <IncidentStateBadge state={i.state} /><SeverityBadge severity={i.severity} />
      </span>
      {i.resource_keys.length > 0 && (
        <span className="flex min-w-0 flex-wrap gap-1">
          {i.resource_keys.slice(0, 3).map((k) => <span key={k} className="max-w-full truncate rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">{k}</span>)}
          {i.resource_keys.length > 3 && <span className="text-[11px] text-subtle">+{i.resource_keys.length - 3}</span>}
        </span>
      )}
    </Link>
  );
}

function Grid({ ws, rows }: { ws: string; rows: Incident[] }) {
  const pager = usePager(rows, 9);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pager.slice.map((i) => <IncidentCard key={i.id} ws={ws} i={i} />)}
      </div>
      <Pager {...pager} noun="incidents" />
    </>
  );
}

export function IncidentsPage({ ws }: { ws: string }) {
  const state = useApi(() => api.incidents(ws), [ws], { pollMs: 15000 });
  const [filter, setFilter] = useState<Filter>("open");
  const [declaring, setDeclaring] = useState(false);
  const [range, setRange] = useState<TimeRange>("all");
  const [sev, setSev] = useState<Severity | "any">("any");
  const [q, setQ] = useState("");
  const me = useApi(() => api.me(ws), [ws]);
  const canDeclare = me.data?.permissions.includes("incident.declare") ?? false;
  const all = (state.data ?? []).filter((i) => withinRange(i.detected_at, range) && (sev === "any" || i.severity === sev)
    && matchesText(q, i.title, i.source, ...i.resource_keys));
  const count = (f: Filter) => (state.data ? all.filter(match(f)).length : undefined);

  return (
    <div>
      <PageHeader title="Incidents"
        description="Alerts are raw signals; suspected and confirmed incidents were triaged by a person. Nothing changes in production without an approved backup."
        actions={canDeclare ? <Button variant="primary" onClick={() => setDeclaring(true)}><Plus size={14} aria-hidden />Declare incident</Button> : undefined} />
      <LineTabs<Filter> label="Filter incidents" value={filter} onChange={setFilter} className="mb-5" tabs={[
        { id: "open", label: "Open", count: count("open") }, { id: "alert", label: "Alerts", count: count("alert") },
        { id: "suspected", label: "Suspected", count: count("suspected") }, { id: "confirmed", label: "Confirmed", count: count("confirmed") },
        { id: "resolved", label: "Resolved", count: count("resolved") }, { id: "all", label: "All", count: count("all") },
      ]} />
      <Toolbar className="mb-4 flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Search title, source or service" />
        <Select aria-label="Severity" value={sev} onChange={(e) => setSev(e.target.value as Severity | "any")} className="w-36!">
          <option value="any">Any severity</option>
          {(["critical", "high", "medium", "low", "info"] as Severity[]).map((v) => <option key={v} value={v}>{v.charAt(0).toUpperCase() + v.slice(1)}</option>)}
        </Select>
        <TimeSelect value={range} onChange={setRange} />
      </Toolbar>
      <AsyncBlock state={state}>
        {() => {
          const rows = all.filter(match(filter));
          return rows.length === 0
            ? <EmptyState title="No incidents in this view">Vendor status pages, Datadog, PagerDuty, Grafana, Prometheus, Airflow, DataHub and the signed webhook open incidents automatically.</EmptyState>
            : <Grid key={filter} ws={ws} rows={rows} />;
        }}
      </AsyncBlock>
      <DeclareIncidentDialog ws={ws} open={declaring} onClose={() => setDeclaring(false)} onCreated={state.reload} />
    </div>
  );
}
