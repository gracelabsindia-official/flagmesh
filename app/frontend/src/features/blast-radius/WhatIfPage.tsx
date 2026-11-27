"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

import { Badge, HealthBadge } from "@/components/ui/badges";
import { Button, Mono, PageHeader, Panel } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { api, ApiError } from "@/services/api";
import type { BlastRadius } from "@/types/api";

import { BlastRadiusView } from "./BlastRadiusView";

/** Ad-hoc impact analysis: "if these dependencies failed, what would break?" Read-only. */
export function WhatIfPage({ ws }: { ws: string }) {
  const resources = useApi(() => api.resources(ws), [ws]);
  // ?resource=key (from Home's "See what breaks") preselects and analyses straight away.
  const initial = useSearchParams().getAll("resource");
  const [picked, setPicked] = useState<string[]>(initial);
  const first = useApi(() => initial.length ? api.blastRadius(ws, initial) : Promise.resolve(null), [ws]);
  const [ran, setRan] = useState<BlastRadius | null>(null);
  const result = ran ?? first.data;
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try { setRan(await api.blastRadius(ws, picked)); setError(null); }
    catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title="What if…"
        description="Select one or more dependencies to see every feature that depends on them, directly or transitively, with fallbacks and coverage gaps. This is analysis only; no incident is opened and nothing changes." />
      <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
        <Panel title="Failed dependencies" padded={false}
          actions={<Button size="sm" variant="primary" disabled={!picked.length || busy} onClick={run}>Analyse</Button>}>
          <AsyncBlock state={resources} isEmpty={(d) => d.length === 0}
            empty={<p className="p-4 text-sm text-muted">No dependencies registered.</p>}>
            {(rs) => (
              <ul className="max-h-[560px] divide-y divide-border overflow-y-auto">
                {rs.map((r) => (
                  <li key={r.id}>
                    <label className="flex cursor-pointer items-center gap-2 px-4 py-2 text-sm hover:bg-surface-2/60">
                      <input type="checkbox" className="accent-[var(--accent)]" checked={picked.includes(r.key)}
                        onChange={() => setPicked((p) => p.includes(r.key) ? p.filter((x) => x !== r.key) : [...p, r.key])} />
                      <Mono className="min-w-0 flex-1 truncate">{r.key}</Mono>
                      <HealthBadge health={r.health} />
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </AsyncBlock>
        </Panel>
        <div className="min-w-0">
          {error && <ErrorState error={error} onRetry={run} />}
          {busy && <LoadingState />}
          {!busy && !error && !result && <EmptyState title="Choose dependencies to analyse" />}
          {!busy && result && (
            <>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {result.origin_resources.map((k) => <Badge key={k} tone="accent">{k}</Badge>)}
              </div>
              <BlastRadiusView data={result} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
