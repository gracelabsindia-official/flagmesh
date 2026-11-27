"use client";

import { useEffect, useState } from "react";

import { useApi } from "@/hooks/useApi";
import { api } from "@/services/api";

import { isTroubled } from "../insights/shared";
import { useLive } from "../live/LiveEvents";
import { Hero } from "./Hero";
import { BusinessView } from "./BusinessView";
import { LensLabel, lensesFor, LensSwitch, type Lens } from "./lens";
import { LiveTicker, UptimeBars } from "./LiveStrip";
import { RoleBoard } from "./RoleBoard";
import { SetupGuide } from "./SetupGuide";

const OPEN = new Set(["alert", "suspected", "confirmed"]);

export function OverviewPage({ ws }: { ws: string }) {
  const incidents = useApi(() => api.incidents(ws), [ws], { pollMs: 15000 });
  const resources = useApi(() => api.resources(ws), [ws], { pollMs: 30000 });
  const pending = useApi(() => api.actionRequests(ws, { status: "proposed" }), [ws], { pollMs: 10000 });
  const features = useApi(() => api.features(ws), [ws]);
  const fallbacks = useApi(() => api.fallbacks(ws), [ws]);
  const graph = useApi(() => api.graph(ws), [ws], { pollMs: 30000 });
  const bench = useApi(() => api.benchmarks(ws), [ws]);
  const vendors = useApi(() => api.vendorStatus(ws), [ws], { pollMs: 60000 });
  const me = useApi(() => api.me(ws), [ws]);
  const { events } = useLive();

  const open = incidents.data ? incidents.data.filter((i) => OPEN.has(i.state)) : null;
  const vendorList = vendors.data?.vendors ?? null;

  const [lens, setLensState] = useState<Lens | null>(null);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("fm-lens"); } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the last view after hydration
    if (saved === "leadership" || saved === "oncall") setLensState(saved);
  }, []);
  // Each role sees its own view; only roles with both get the switch. Nothing renders until the
  // role is known, so a viewer never flashes the on-call view.
  const allowed = me.data ? lensesFor(me.data.role) : [];
  const current: Lens | null = lens && allowed.includes(lens) ? lens : allowed[0] ?? null;
  const setLens = (l: Lens) => { setLensState(l); try { localStorage.setItem("fm-lens", l); } catch { /* ignore */ } };

  return (
    <div>
      <Hero ws={ws} open={open} resources={resources.data} graph={graph.data} pending={pending.data?.length ?? null}
        featureCount={features.data ? features.data.length : null}
        timeToBackup={bench.data ? bench.data.yours.time_to_backup.median_minutes : undefined}
        vendorIssues={vendorList ? vendorList.filter(isTroubled).length : null}
        aside={!current ? undefined : allowed.length > 1 ? <LensSwitch value={current} onChange={setLens} /> : <LensLabel value={current} />} />

      <SetupGuide ws={ws} me={me.data} resources={resources.data} features={features.data} fallbacks={fallbacks.data} />
      <LiveTicker ws={ws} />

      {current === null ? null : current === "leadership" ? (
        <BusinessView ws={ws} me={me.data} bench={bench.data} vendors={vendorList} />
      ) : (
        <RoleBoard ws={ws} me={me.data} open={open} pending={pending.data} resources={resources.data}
          features={features.data} fallbacks={fallbacks.data} events={events} />
      )}
      {current && <div className="mt-4"><UptimeBars ws={ws} /></div>}
    </div>
  );
}
