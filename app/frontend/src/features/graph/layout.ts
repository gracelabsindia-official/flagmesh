// Deterministic layered layout for the dependency graph: features on the left, then each
// resource placed one column right of its deepest dependent. No layout library required.
import type { Graph, GraphNode } from "@/types/api";

export interface Placed extends GraphNode { x: number; y: number; layer: number }
export const NODE_W = 248;
export const NODE_H = 52;
const COL_GAP = 120;
const ROW_GAP = 16;

export function layout(graph: Graph): { nodes: Placed[]; width: number; height: number } {
  const layer = new Map<string, number>();
  for (const n of graph.nodes) layer.set(n.id, n.kind === "feature" ? 0 : 1);
  // Longest-path layering; bounded iterations guard against accidental cycles.
  for (let i = 0; i < graph.nodes.length; i++) {
    let changed = false;
    for (const e of graph.edges) {
      const want = (layer.get(e.source) ?? 0) + 1;
      if ((layer.get(e.target) ?? 0) < want) { layer.set(e.target, want); changed = true; }
    }
    if (!changed) break;
  }
  const columns = new Map<number, GraphNode[]>();
  for (const n of graph.nodes) {
    const l = layer.get(n.id) ?? 0;
    columns.set(l, [...(columns.get(l) ?? []), n]);
  }
  // Order each column by the average row of its parents so lines cross less, then centre columns.
  const row = new Map<string, number>();
  const sorted = [...columns.entries()].sort((a, b) => a[0] - b[0]);
  for (const [, nodes] of sorted) {
    const score = (n: GraphNode) => {
      const ps = graph.edges.filter((e) => e.target === n.id).map((e) => row.get(e.source)).filter((v): v is number => v !== undefined);
      return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : Number.MAX_SAFE_INTEGER;
    };
    nodes.sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name)).forEach((n, i) => row.set(n.id, i));
  }
  const tallest = Math.max(1, ...sorted.map(([, ns]) => ns.length));
  const height = tallest * (NODE_H + ROW_GAP) - ROW_GAP;
  const placed: Placed[] = [];
  for (const [l, nodes] of sorted) {
    const offset = (height - (nodes.length * (NODE_H + ROW_GAP) - ROW_GAP)) / 2;
    nodes.forEach((n) => placed.push({ ...n, layer: l, x: l * (NODE_W + COL_GAP), y: offset + (row.get(n.id) ?? 0) * (NODE_H + ROW_GAP) }));
  }
  const maxLayer = Math.max(0, ...placed.map((p) => p.layer));
  return { nodes: placed, width: (maxLayer + 1) * (NODE_W + COL_GAP) - COL_GAP, height };
}

/** All nodes upstream (dependents) of the given node, used for impact highlighting. */
export function dependentsOf(graph: Graph, id: string): Set<string> {
  const out = new Set<string>([id]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of graph.edges) if (e.target === cur && !out.has(e.source)) { out.add(e.source); queue.push(e.source); }
  }
  return out;
}

/** All nodes downstream (dependencies) of the given node. */
export function dependenciesOf(graph: Graph, id: string): Set<string> {
  const out = new Set<string>([id]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of graph.edges) if (e.source === cur && !out.has(e.target)) { out.add(e.target); queue.push(e.target); }
  }
  return out;
}
