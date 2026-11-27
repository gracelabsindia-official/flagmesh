"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { ArrowRight, Maximize2, ZoomIn, ZoomOut } from "lucide-react";

import { Badge, ConfidenceBadge, HealthBadge } from "@/components/ui/badges";
import { Input } from "@/components/ui/forms";
import { Drawer } from "@/components/ui/LineTabs";
import { Button, Mono, PageHeader } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { logoForResource } from "@/lib/logos";
import { api } from "@/services/api";
import type { Graph } from "@/types/api";

import { dependenciesOf, dependentsOf, layout, NODE_H, NODE_W } from "./layout";

const HEALTH: Record<string, string> = {
  healthy: "var(--healthy)", degraded: "var(--degraded)", unavailable: "var(--unavailable)",
  compromised: "var(--compromised)", unknown: "var(--unknown)",
};
const BAD = new Set(["degraded", "unavailable", "compromised"]);
const PAD = { x: 24, top: 44, bottom: 16 };
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function laneName(layer: number, last: number) {
  if (layer === 0) return "Features · what users see";
  if (layer === last && last > 1) return "Vendors and data";
  return "Services";
}

function Canvas({ ws, graph }: { ws: string; graph: Graph }) {
  const { nodes, width, height } = useMemo(() => layout(graph), [graph]);
  const pos = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const fit = useMemo(() => ({ x: -PAD.x, y: -PAD.top, w: width + PAD.x * 2, h: height + PAD.top + PAD.bottom }), [width, height]);
  const [view, setView] = useState(fit);
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const drag = useRef<{ x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const focus = hover ?? open;
  const path = useMemo(() => {
    if (!focus) return null;
    return new Set([...dependentsOf(graph, focus), ...dependenciesOf(graph, focus)]);
  }, [graph, focus]);
  const q = query.trim().toLowerCase();
  const lastLayer = Math.max(0, ...nodes.map((n) => n.layer));
  const lanes = [...new Set(nodes.map((n) => n.layer))].sort();

  const zoom = (f: number) => setView((v) => {
    const w = Math.min(Math.max(v.w / f, fit.w / 4), fit.w * 3), h = (w / v.w) * v.h;
    return { x: v.x + (v.w - w) / 2, y: v.y + (v.h - h) / 2, w, h };
  });
  const onWheel = (e: WheelEvent) => zoom(e.deltaY > 0 ? 0.9 : 1.1);
  const onDown = (e: PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY }; };
  const onMove = (e: PointerEvent) => {
    if (!drag.current || !svgRef.current) return;
    if (!svgRef.current.hasPointerCapture(e.pointerId)) {
      if (Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) < 4) return;
      svgRef.current.setPointerCapture(e.pointerId);
    }
    const scale = view.w / svgRef.current.clientWidth;
    const dx = (e.clientX - drag.current.x) * scale, dy = (e.clientY - drag.current.y) * scale;
    drag.current = { x: e.clientX, y: e.clientY };
    setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
  };
  const onKey = (id: string) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(id); } };

  const sel = open ? pos.get(open) : undefined;
  const breaks = sel ? [...dependentsOf(graph, sel.id)].map((id) => pos.get(id)).filter((n) => n && n.kind === "feature" && n.id !== sel.id) : [];
  const needs = sel ? graph.edges.filter((e) => e.source === sel.id).map((e) => ({ e, n: pos.get(e.target) })) : [];
  const troubled = nodes.filter((n) => n.kind !== "feature" && BAD.has(n.health ?? "")).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input aria-label="Find a feature or service" placeholder="Find a feature or service…" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-64" />
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted" aria-label="Legend">
          {(["healthy", "degraded", "unavailable", "unknown"] as const).map((h) => (
            <span key={h} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: HEALTH[h] }} />{h === "unknown" ? "Unknown (no evidence)" : h[0]!.toUpperCase() + h.slice(1)}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke="var(--border-strong)" strokeDasharray="4 3" strokeWidth="1.5" /></svg>Not verified</span>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {troubled > 0 && <Badge tone="unavailable">{troubled} in trouble</Badge>}
          <Button size="sm" aria-label="Zoom in" onClick={() => zoom(1.2)}><ZoomIn size={13} /></Button>
          <Button size="sm" aria-label="Zoom out" onClick={() => zoom(1 / 1.2)}><ZoomOut size={13} /></Button>
          <Button size="sm" aria-label="Fit to screen" onClick={() => setView(fit)}><Maximize2 size={13} /></Button>
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-1">
        <svg ref={svgRef} role="group" aria-label="Dependency map. Tab to a node and press Enter for details."
          className="h-[calc(100dvh-22rem)] min-h-[380px] w-full cursor-grab touch-none select-none active:cursor-grabbing"
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet"
          onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)}>
          <defs>
            <pattern id="fm-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--border)" /></pattern>
          </defs>
          <rect x={view.x - fit.w} y={view.y - fit.h} width={view.w + fit.w * 2} height={view.h + fit.h * 2} fill="url(#fm-dots)" />
          {lanes.map((l) => (
            <text key={l} x={l * (NODE_W + 120)} y={-18} fontSize={11} fontWeight={600} letterSpacing="0.08em" fill="var(--text-subtle)">
              {laneName(l, lastLayer).toUpperCase()}
            </text>
          ))}
          {graph.edges.map((e) => {
            const a = pos.get(e.source), b = pos.get(e.target);
            if (!a || !b) return null;
            const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2, mx = (x1 + x2) / 2;
            const on = path ? path.has(e.source) && path.has(e.target) : false;
            const bad = BAD.has(b.health ?? "");
            return (
              <path key={e.id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none"
                stroke={bad ? HEALTH[b.health!] : on ? "var(--accent)" : "var(--border-strong)"} strokeWidth={on || bad ? 2.2 : 1.4}
                strokeDasharray={e.confidence === "verified" && !e.stale ? undefined : "5 4"} opacity={path && !on ? 0.15 : 1} />
            );
          })}
          {nodes.map((n) => {
            const feature = n.kind === "feature";
            const dim = (path && !path.has(n.id)) || (q && !`${n.key} ${n.name}`.toLowerCase().includes(q));
            const logo = feature ? undefined : logoForResource(n.key, n.name);
            const tone = feature ? "var(--accent)" : HEALTH[n.health ?? "unknown"];
            const tx = logo ? 44 : 16;
            return (
              <g key={n.id} transform={`translate(${n.x},${n.y})`} opacity={dim ? 0.25 : 1} tabIndex={0} role="button"
                aria-label={`${n.name}, ${feature ? "feature" : `${n.kind.replace(/_/g, " ")}, ${n.health}`}`}
                onClick={() => setOpen(n.id)} onKeyDown={onKey(n.id)} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(n.id)} onBlur={() => setHover(null)} className="cursor-pointer outline-none">
                <rect width={NODE_W} height={NODE_H} rx={12} fill={feature ? "var(--accent-soft)" : "var(--surface)"}
                  stroke={n.id === open || n.id === hover ? "var(--accent)" : "var(--border)"} strokeWidth={n.id === open || n.id === hover ? 2 : 1}
                  strokeDasharray={!feature && n.health === "unknown" ? "5 4" : undefined} />
                <rect x={0} y={10} width={4} height={NODE_H - 20} rx={2} fill={tone} />
                {logo && <image href={`/integrations/${logo}.svg`} x={14} y={NODE_H / 2 - 11} width={22} height={22} />}
                <title>{n.name}</title>
                <text x={tx} y={22} fontSize={13} fontWeight={600} fill="var(--text)">{short(n.name, logo ? 26 : 29)}</text>
                <text x={tx} y={39} fontSize={11} fill="var(--text-subtle)">{feature ? `feature · ${n.criticality}` : `${n.kind.replace(/_/g, " ")} · ${n.health}`}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="mt-2 text-xs text-subtle">Lines run from a feature to what it needs. Hover to light up the whole path; red lines lead into a service that is down. Drag to pan, scroll to zoom.</p>

      <Drawer open={Boolean(sel)} onClose={() => setOpen(null)} title={sel?.name ?? ""}
        subtitle={sel ? <span className="inline-flex flex-wrap items-center gap-2"><Mono>{sel.key}</Mono>{sel.kind !== "feature" && <HealthBadge health={sel.health} />}<span>{sel.kind.replace(/_/g, " ")} · {sel.criticality}</span></span> : undefined}
        footer={sel && (sel.kind === "feature"
          ? <Link href={`/w/${ws}/features`} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">Open features <ArrowRight size={13} aria-hidden /></Link>
          : <Link href={`/w/${ws}/blast-radius?resource=${encodeURIComponent(sel.key)}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg hover:bg-accent-hover">What if it fails? <ArrowRight size={14} aria-hidden /></Link>)}>
        {sel && (
          <div className="space-y-6">
            <p className="text-muted">Owner: {sel.owner_team ?? <span className="text-degraded">unassigned</span>}</p>
            {sel.kind !== "feature" && (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-subtle">If it fails, these features break</h3>
                {breaks.length === 0 ? <Badge tone="unknown">Nothing declared</Badge> : (
                  <ul className="flex flex-wrap gap-1.5">{breaks.map((f) => <li key={f!.id}><Badge tone="accent">{f!.name}</Badge></li>)}</ul>
                )}
              </section>
            )}
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-subtle">Depends on</h3>
              {needs.length === 0 ? <p className="text-muted">Nothing declared.</p> : (
                <ul className="space-y-1.5">
                  {needs.map(({ e, n }) => (
                    <li key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2/70 px-3 py-2">
                      <span className="font-medium">{n?.name}</span>{n && <HealthBadge health={n.health} />}
                      <ConfidenceBadge value={e.confidence} />{e.stale && <Badge tone="unknown">stale</Badge>}
                      <span className="text-xs text-subtle">{e.provenance}</span>
                      {e.evidence_url && <a className="text-xs text-accent hover:underline" href={e.evidence_url} target="_blank" rel="noreferrer">evidence</a>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </Drawer>
    </div>
  );
}

export function GraphPage({ ws }: { ws: string }) {
  const graph = useApi(() => api.graph(ws), [ws], { pollMs: 30000 });
  return (
    <div>
      <PageHeader title="Dependency map" description="Which features need which services and vendors. Only declared or integration-sourced links appear; nothing is guessed." />
      <AsyncBlock state={graph} isEmpty={(g) => g.nodes.length === 0}
        empty={<EmptyState title="Nothing declared yet">Add a feature and tick the services it needs; the map draws itself.</EmptyState>}>
        {(g) => <Canvas ws={ws} graph={g} />}
      </AsyncBlock>
    </div>
  );
}
