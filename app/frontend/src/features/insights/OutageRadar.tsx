"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Cloud, ExternalLink, Globe2, Newspaper, RefreshCw, Server, TriangleAlert, type LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { Drawer } from "@/components/ui/LineTabs";
import { Pager, usePager } from "@/components/ui/pager";
import { Panel } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { absTime, humanize, relTime } from "@/lib/format";
import { vendorLogo } from "@/lib/logos";
import { api, type OutageFeed, type OutageItem, type OutageSource } from "@/services/api";

const POLL_MS = 30000;
const KIND: Record<string, { label: string; plural: string; icon: LucideIcon }> = {
  vendor: { label: "Vendor", plural: "Vendor status pages", icon: Server },
  cloud: { label: "Cloud", plural: "Cloud providers", icon: Cloud },
  internet: { label: "Internet", plural: "Internet monitors", icon: Globe2 },
  news: { label: "News", plural: "News", icon: Newspaper },
};
const LOGO: Record<string, string> = { gcp: "google", azure: "microsoft", segment: "segment", mixpanel: "mixpanel", slack: "slack" };
const logoOf = (i: { vendor_id: string; source: string }) => LOGO[i.source] ?? vendorLogo(i.vendor_id);

/** The live feed, refreshed every 30 s. The server checks each source on its own schedule. */
export function useOutageFeed(ws: string) {
  return useApi(() => api.outageFeed(ws), [ws], { pollMs: POLL_MS });
}

/** A clock that ticks every second, for "checked 12 s ago" without impure renders. */
function useClock(fallback: Date | null): number {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now ?? fallback?.getTime() ?? 0;
}

function StatusChip({ item }: { item: OutageItem }) {
  if (item.kind === "news") return <Badge tone="neutral" icon={<Newspaper size={11} aria-hidden />}>News</Badge>;
  if (!item.ongoing) return <Badge tone="neutral" icon={<CheckCircle2 size={11} aria-hidden />}>Resolved</Badge>;
  const severe = item.impact === "critical" || item.impact === "major";
  const word = item.status && !["ongoing", "detected"].includes(item.status) ? humanize(item.status) : "Ongoing";
  return <Badge tone={severe ? "unavailable" : "degraded"} icon={<TriangleAlert size={11} aria-hidden />}>{word}</Badge>;
}

/** "Scanning 68 sources": real counts, and the source checked most recently, cycling. */
/** First load of the radar: a sweeping radar while ~70 sources are checked from the server. */
export function RadarLoader() {
  const kinds = ["Vendor status pages", "AWS, Google Cloud and Azure health", "Internet outage monitors", "Outage news"];
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-4 px-4 py-10 text-center">
      <span aria-hidden className="relative grid size-24 place-items-center rounded-full border border-border bg-surface-2">
        <span className="absolute inset-3 rounded-full border border-border" />
        <span className="absolute inset-7 rounded-full border border-border" />
        <span className="fm-sweep absolute inset-0 rounded-full" />
        <span className="fm-ping absolute left-[62%] top-[30%] size-2 rounded-full bg-degraded" />
        <span className="fm-ping absolute left-[28%] top-[64%] size-1.5 rounded-full bg-unavailable [animation-delay:600ms]" />
        <span className="relative size-2 rounded-full bg-accent" />
      </span>
      <div>
        <p className="font-medium">Checking about 70 live sources…</p>
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {kinds.map((k, i) => <li key={k} className="fm-rise" style={{ animationDelay: `${i * 250}ms` }}>{k}</li>)}
        </ul>
        <p className="mt-3 text-[11px] text-subtle">The first check can take up to 20 seconds; after that it refreshes in the background.</p>
      </div>
    </div>
  );
}

export function Scanning({ feed, now, refreshing = false }: { feed: OutageFeed; now: number; refreshing?: boolean }) {
  const answered = feed.sources.filter((s) => s.ok).length;
  const failing = feed.sources.filter((s) => s.ok === false).length;
  const checked = feed.sources.filter((s) => s.checked_at).sort((a, b) => (b.checked_at ?? "").localeCompare(a.checked_at ?? ""));
  const current = checked.length ? checked[Math.floor(now / 2500) % Math.min(checked.length, 12)] : undefined;
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted" aria-live="off">
      {refreshing ? <RefreshCw size={12} aria-hidden className="fm-spin shrink-0 text-accent" /> : (
        <span className="relative flex size-2.5 shrink-0" aria-hidden>
          <span className="fm-ping absolute inline-flex size-full rounded-full bg-healthy/50" />
          <span className="relative inline-flex size-2.5 rounded-full bg-healthy" />
        </span>
      )}
      {refreshing && <span className="sr-only">Refreshing</span>}
      <span className="min-w-0 truncate">Scanning <span className="tnum font-semibold text-fg">{feed.sources.length}</span> sources<span className="hidden sm:inline"> · {answered} answered{failing ? ` · ${failing} not answering` : ""}</span></span>
      {current && <span className="hidden min-w-0 truncate text-subtle 2xl:inline">· {current.name} checked {relTime(current.checked_at, now)}</span>}
    </div>
  );
}

function OutageRow({ item, now, index, onOpen }: { item: OutageItem; now: number; index: number; onOpen: () => void }) {
  const K = KIND[item.kind] ?? KIND.vendor!;
  return (
    <li className="fm-row-in" style={{ animationDelay: `${Math.min(index, 10) * 35}ms` }}>
      <button type="button" onClick={onOpen} className="flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-2">
        <BrandTile size="sm" logo={logoOf(item)} icon={K.icon} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" title={item.title}>{item.title}</span>
          <span className="block truncate text-xs text-subtle">{item.vendor}{item.vendor !== K.label && ` · ${K.label}`} · {relTime(item.updated_at, now)}</span>
        </span>
        {item.mine && <span className="hidden shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent sm:inline">You use it</span>}
        <span className="shrink-0"><StatusChip item={item} /></span>
      </button>
    </li>
  );
}

function OutageDetail({ ws, item }: { ws: string; item: OutageItem }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip item={item} />
        {item.impact && item.impact !== "none" && <Badge tone="neutral">impact: {item.impact}</Badge>}
        {item.mine && <Badge tone="accent">You depend on this: {item.mine}</Badge>}
      </div>
      {item.detail ? <p className="whitespace-pre-line text-muted">{item.detail}</p> : <p className="text-muted">No description was published with it.</p>}
      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="text-xs text-subtle">Started</dt><dd className="mt-0.5">{item.started_at ? absTime(item.started_at) : "Not published"}</dd></div>
        <div><dt className="text-xs text-subtle">Last update</dt><dd className="mt-0.5">{item.updated_at ? absTime(item.updated_at) : "Not published"}</dd></div>
        <div><dt className="text-xs text-subtle">Source</dt><dd className="mt-0.5">{item.source_name}</dd></div>
        <div><dt className="text-xs text-subtle">Kind</dt><dd className="mt-0.5">{KIND[item.kind]?.label ?? item.kind}</dd></div>
      </dl>
      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
        <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-accent">Read it at the source <ExternalLink size={12} aria-hidden /></a>
        {item.mine && <Link href={`/w/${ws}/blast-radius?resource=${encodeURIComponent(item.mine)}`} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">See what breaks <ArrowRight size={13} aria-hidden /></Link>}
      </div>
    </div>
  );
}

/** A list of outages with a detail drawer. */
function OutageList({ ws, items, now, pageSize }: { ws: string; items: OutageItem[]; now: number; pageSize: number }) {
  const pager = usePager(items, pageSize);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((i) => i.id === openId);
  return (
    <>
      <ul className="space-y-0.5">
        {pager.slice.map((i, n) => <OutageRow key={i.id} item={i} now={now} index={n} onOpen={() => setOpenId(i.id)} />)}
      </ul>
      {pager.pages > 1 && <Pager {...pager} noun="items" />}
      <Drawer open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.title ?? ""}
        subtitle={open ? `${open.vendor} · ${KIND[open.kind]?.label ?? open.kind}` : undefined}
        icon={open ? <BrandTile size="sm" logo={logoOf(open)} icon={KIND[open.kind]?.icon ?? Server} /> : undefined}>
        {open && <OutageDetail ws={ws} item={open} />}
      </Drawer>
    </>
  );
}

/** Compact radar for the Command center's live feed. */
export function RadarFeed({ ws, limit = 6 }: { ws: string; limit?: number }) {
  const state = useOutageFeed(ws);
  const now = useClock(state.fetchedAt);
  return (
    <AsyncBlock state={state} loader={<RadarLoader />}>
      {(feed) => {
        const items = [...feed.items].sort((a, b) => Number(Boolean(b.mine && b.ongoing)) - Number(Boolean(a.mine && a.ongoing)) || Number(b.ongoing) - Number(a.ongoing)).slice(0, limit);
        return (
          <div className="px-3 py-2">
            <div className="px-2 pb-1.5"><Scanning feed={feed} now={now} refreshing={state.loading} /></div>
            {items.length ? <OutageList ws={ws} items={items} now={now} pageSize={limit} /> : <p className="px-2 py-4 text-sm text-muted">Nothing reported in the last 72 hours by the sources that answered.</p>}
            <Link href={`/w/${ws}/insights?tab=outages`} className="mt-1 inline-flex items-center gap-1 px-2 text-xs font-medium text-accent hover:underline">
              Open the outage radar <ArrowRight size={12} aria-hidden />
            </Link>
          </div>
        );
      }}
    </AsyncBlock>
  );
}

type Filter = "all" | "ongoing" | "mine" | "vendor" | "cloud" | "internet" | "news";
const FILTERS: { id: Filter; label: string; test: (i: OutageItem) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "ongoing", label: "Ongoing", test: (i) => i.ongoing && i.kind !== "news" },
  { id: "mine", label: "Your vendors", test: (i) => Boolean(i.mine) },
  { id: "vendor", label: "Vendors", test: (i) => i.kind === "vendor" },
  { id: "cloud", label: "Cloud", test: (i) => i.kind === "cloud" },
  { id: "internet", label: "Internet", test: (i) => i.kind === "internet" },
  { id: "news", label: "News", test: (i) => i.kind === "news" },
];

function SourceGrid({ sources, now }: { sources: OutageSource[]; now: number }) {
  const needsToken = sources.filter((s) => s.ok === null && s.error);
  return (
    <div className="space-y-4">
      {Object.entries(KIND).map(([kind, k]) => {
        const group = sources.filter((s) => s.kind === kind);
        if (!group.length) return null;
        return (
          <section key={kind}>
            <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-subtle"><k.icon size={13} aria-hidden />{k.plural} · {group.length}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {group.map((s) => {
                const fresh = s.checked_at ? now - new Date(s.checked_at).getTime() < 20000 : false;
                const state = s.ok ? "answered" : s.ok === false ? "not answering" : s.error ? "needs setup" : "waiting";
                return (
                  <li key={s.id}>
                    <a href={s.home} target="_blank" rel="noreferrer" aria-label={`${s.name}: ${state}`}
                      title={`${s.name}: ${state}${s.checked_at ? `, checked ${relTime(s.checked_at, now)}` : ""}${s.error ? `. ${s.error}` : ""}${s.ok ? `. ${s.items} item${s.items === 1 ? "" : "s"}` : ""}`}
                      className={cx("block size-3.5 rounded-[4px] transition-shadow",
                        s.ok ? "bg-healthy/70" : s.ok === false ? "bg-unavailable/70" : "bg-surface-3",
                        fresh && "shadow-[0_0_0_3px_var(--healthy-soft)]")} />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="flex flex-wrap items-center gap-3 text-[11px] text-subtle">
        <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-healthy/70" />answered</span>
        <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-unavailable/70" />not answering</span>
        <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-surface-3" />waiting or needs setup</span>
      </p>
      {needsToken.map((s) => <p key={s.id} className="text-xs text-muted">{s.name}: {s.error}</p>)}
      <p className="text-xs text-subtle">Checked from the FlagMesh server: status pages every 3 minutes, internet monitors every 10, news every 5 to 30. Nothing is stored or invented; a source that fails says so.</p>
    </div>
  );
}

/** The Reliability tab: every live outage, with filters and the health of each source. */
export function OutageRadarTab({ ws }: { ws: string }) {
  const state = useOutageFeed(ws);
  const now = useClock(state.fetchedAt);
  const [filter, setFilter] = useState<Filter>("all");
  return (
    <AsyncBlock state={state} loader={<RadarLoader />}>
      {(feed) => {
        const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0]!;
        const items = feed.items.filter(f.test);
        return (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Panel title="Live outages, last 72 hours" actions={<Scanning feed={feed} now={now} refreshing={state.loading} />} padded={false}>
              <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5">
                {FILTERS.map((x) => {
                  const n = feed.items.filter(x.test).length;
                  return (
                    <button key={x.id} type="button" aria-pressed={filter === x.id} onClick={() => setFilter(x.id)}
                      className={cx("h-7 rounded-full border px-2.5 text-xs font-medium transition-colors",
                        filter === x.id ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:border-border-strong hover:text-fg")}>
                      {x.label} <span className="tnum text-subtle">{n}</span>
                    </button>
                  );
                })}
              </div>
              <div className="px-3 py-2">
                {items.length ? <OutageList key={filter} ws={ws} items={items} now={now} pageSize={8} />
                  : <p className="px-2 py-6 text-sm text-muted">Nothing in this view from the sources that answered.</p>}
              </div>
            </Panel>
            <Panel title="Sources">
              <SourceGrid sources={feed.sources} now={now} />
            </Panel>
          </div>
        );
      }}
    </AsyncBlock>
  );
}
