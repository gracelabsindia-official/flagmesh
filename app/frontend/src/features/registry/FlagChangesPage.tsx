"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badges";
import { Input } from "@/components/ui/forms";
import { Mono, PageHeader, Toolbar } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { useApi } from "@/hooks/useApi";
import { absTime, relTime } from "@/lib/format";
import { api } from "@/services/api";

const RECENT_HOURS = 24;

interface Row { key: string; flag: string; project: string; env: string; enabled: boolean; value: unknown; at: string | null; feature: string | null }

/**
 * Every flag's current state in every Flagsmith environment, most recently changed first. When an
 * incident starts, a flag flipped shortly before it is the first thing to rule out.
 */
export function FlagChangesPage({ ws }: { ws: string }) {
  const data = useApi(async () => {
    const [catalog, features] = await Promise.all([api.flagsmithCatalog(ws), api.features(ws)]);
    return { catalog, features };
  }, [ws], { pollMs: 60000 });
  const [q, setQ] = useState("");
  // Judged against fetch time, keeping render pure.
  const cutoff = (data.fetchedAt?.getTime() ?? 0) - RECENT_HOURS * 3600_000;

  return (
    <div>
      <PageHeader title="Recent flag changes"
        description="What every Flagsmith flag is set to right now, newest change first. A flag changed just before an incident is the first thing to rule out. Read live from Flagsmith; environment defaults only, not segment or identity overrides." />
      <AsyncBlock state={data}
        isEmpty={(d) => !d.catalog.configured || !!d.catalog.error || d.catalog.projects.every((p) => p.flags.length === 0)}
        empty={<EmptyState title={data.data?.catalog.error ? "Couldn't reach Flagsmith" : "No flags to show"}>
          {data.data?.catalog.error ?? (data.data?.catalog.configured === false
            ? "Flagsmith is not connected on this server. Set FLAGMESH_FLAGSMITH_API_KEY and restart the API."
            : "This Flagsmith organisation has no flags yet. Create one from New feature on the Features page.")}
        </EmptyState>}>
        {(d) => {
          const byFlag = new Map(d.features.filter((f) => f.flagsmith_feature_name).map((f) => [f.flagsmith_feature_name!, f.name]));
          const rows: Row[] = d.catalog.projects.flatMap((p) => p.environments.flatMap((e) => e.states.map((s) => ({
            key: `${p.id}:${e.key}:${s.flag}`, flag: s.flag, project: p.name, env: e.name, enabled: s.enabled,
            value: s.value, at: s.updated_at, feature: byFlag.get(s.flag) ?? null,
          })))).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
          const shown = rows.filter((r) => [r.flag, r.env, r.feature ?? ""].some((x) => x.toLowerCase().includes(q.toLowerCase())));
          const recent = rows.filter((r) => r.at && new Date(r.at).getTime() >= cutoff).length;
          return (<>
            <Toolbar className="flex-wrap justify-between">
              <Input aria-label="Search flags" placeholder="Search flags…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
              <p className="text-sm text-muted"><b className="text-fg">{recent}</b> changed in the last {RECENT_HOURS} hours</p>
            </Toolbar>
            <DataTable caption="Flag states" rows={shown} rowKey={(r) => r.key} noun="flag states" columns={[
              { key: "f", header: "Flag", cell: (r) => <div><Mono>{r.flag}</Mono>{r.feature && <div className="text-xs text-subtle">{r.feature}</div>}</div> },
              { key: "e", header: "Environment", cell: (r) => <span>{r.env}<span className="block text-xs text-subtle">{r.project}</span></span> },
              { key: "s", header: "State", cell: (r) => <Badge tone={r.enabled ? "healthy" : "neutral"}>{r.enabled ? "on" : "off"}</Badge> },
              { key: "v", header: "Value", cell: (r) => r.value === null || r.value === undefined || r.value === "" ? <span className="text-subtle">-</span> : <Mono>{JSON.stringify(r.value)}</Mono> },
              { key: "t", header: "Last changed", cell: (r) => r.at ? (
                <span title={absTime(r.at)} className="whitespace-nowrap">{relTime(r.at)}
                  {new Date(r.at).getTime() >= cutoff && <span className="ml-1.5"><Badge tone="degraded">recent</Badge></span>}</span>
              ) : <span className="text-subtle">unknown</span> },
            ]} />
          </>);
        }}
      </AsyncBlock>
    </div>
  );
}
