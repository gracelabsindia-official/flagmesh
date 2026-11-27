"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ExternalLink, Globe2 } from "lucide-react";

import { Badge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { Drawer } from "@/components/ui/LineTabs";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { humanize, relTime } from "@/lib/format";
import { vendorLogo } from "@/lib/logos";
import { api, type VendorStatus } from "@/services/api";
import type { Resource } from "@/types/api";

import { isTroubled, VendorBadge } from "./shared";

/** A registered service that looks like this vendor (key or name contains the vendor id). */
export function matchResource(v: VendorStatus, resources: Resource[] | null): Resource | undefined {
  const id = v.id.toLowerCase();
  return resources?.find((r) => r.key.toLowerCase().includes(id) || r.name.toLowerCase().includes(id));
}

/** One vendor as a small tile; the detail opens in a drawer. */
function VendorTile({ v, mine, onOpen }: { v: VendorStatus; mine?: Resource; onOpen: () => void }) {
  const bad = isTroubled(v);
  const headline = v.incidents[0]?.name ?? v.degraded[0]?.name;
  return (
    <button type="button" onClick={onOpen}
      className={cx("flex min-w-0 flex-col gap-2 rounded-2xl border bg-surface p-3 text-left shadow-1 transition hover:-translate-y-0.5 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-accent",
        bad ? "border-degraded/40" : "border-border")}>
      <span className="flex items-center gap-2.5">
        <BrandTile size="sm" logo={vendorLogo(v.id)} icon={Globe2} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-tight">{v.name}</span>
          <span className="block truncate text-xs text-subtle">{v.use}</span>
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <VendorBadge indicator={v.indicator} />
        {mine && <span className="truncate text-xs font-medium text-accent" title={`You depend on this: ${mine.name}`}>You use it</span>}
      </span>
      {bad && headline && <span className="line-clamp-1 text-xs text-muted" title={headline}>{headline}</span>}
    </button>
  );
}

function VendorDetail({ ws, v, mine }: { ws: string; v: VendorStatus; mine?: Resource }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><VendorBadge indicator={v.indicator} />{mine && <Badge tone="accent">You depend on this: {mine.name}</Badge>}</div>
      <p className="text-muted">{v.error ? "The status page did not answer, so its state is unknown." : v.description}</p>
      {v.degraded.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">Components with issues</h3>
          <ul className="space-y-1">
            {v.degraded.slice(0, 8).map((c) => (
              <li key={c.name} className="flex justify-between gap-2"><span className="truncate">{c.name}</span><span className="shrink-0 text-degraded">{humanize(c.status)}</span></li>
            ))}
            {v.degraded.length > 8 && <li className="text-subtle">and {v.degraded.length - 8} more</li>}
          </ul>
        </section>
      )}
      {v.incidents.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">Open incidents</h3>
          <ul className="space-y-2">
            {v.incidents.slice(0, 5).map((i) => (
              <li key={i.name}>
                {i.url ? <a href={i.url} target="_blank" rel="noreferrer" className="font-medium hover:text-accent hover:underline">{i.name}</a> : <span className="font-medium">{i.name}</span>}
                <div className="text-xs text-subtle">{humanize(i.status)}{i.started_at ? ` · started ${relTime(i.started_at)}` : ""}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
        <a href={v.page} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-accent">Public status page <ExternalLink size={12} aria-hidden /></a>
        {mine && <Link href={`/w/${ws}/blast-radius?resource=${encodeURIComponent(mine.key)}`} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">See what breaks <ArrowRight size={13} aria-hidden /></Link>}
      </div>
    </div>
  );
}

/** Live vendor status tiles, worst first. Used as the Vendors tab of Reliability. */
export function VendorBoard({ ws }: { ws: string }) {
  const state = useApi(() => api.vendorStatus(ws), [ws], { pollMs: 60000 });
  const resources = useApi(() => api.resources(ws), [ws]);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <AsyncBlock state={state}>
      {({ vendors }) => {
        const withMine = vendors.map((v) => ({ v, mine: matchResource(v, resources.data) }));
        const order = (x: (typeof withMine)[number]) => (isTroubled(x.v) ? 0 : x.v.indicator === "unknown" ? 2 : 1) + (x.mine ? 0 : 0.5);
        const sorted = [...withMine].sort((a, b) => order(a) - order(b));
        const troubled = vendors.filter(isTroubled).length;
        const unknown = vendors.filter((v) => v.indicator === "unknown").length;
        const open = sorted.find((x) => x.v.id === openId);
        return (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
              <Badge tone="healthy">{vendors.length - troubled - unknown} operational</Badge>
              <Badge tone={troubled ? "degraded" : "neutral"}>{troubled} with issues</Badge>
              <Badge tone="unknown">{unknown} unknown</Badge>
              <span className="text-xs text-subtle sm:ml-auto">Each vendor&apos;s public status page, refreshed every minute{state.fetchedAt ? ` · updated ${relTime(state.fetchedAt.toISOString())}` : ""}. No answer shows as unknown, never as operational.</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {sorted.map(({ v, mine }) => <VendorTile key={v.id} v={v} mine={mine} onOpen={() => setOpenId(v.id)} />)}
            </div>
            <Drawer open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.v.name ?? ""} subtitle={open?.v.use}
              icon={open ? <BrandTile size="sm" logo={vendorLogo(open.v.id)} icon={Globe2} /> : undefined}>
              {open && <VendorDetail ws={ws} v={open.v} mine={open.mine} />}
            </Drawer>
          </>
        );
      }}
    </AsyncBlock>
  );
}
