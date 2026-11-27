import type { Graph, GraphNode } from "@/types/api";

/** Features that break if this service fails: everything that needs it, directly or through
 *  other services (an edge points from what depends to what it needs). `via` names the first
 *  service in between, or null for a direct dependency. */
export function featuresUsing(g: Graph, id: string): { node: GraphNode; via: string | null }[] {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const found = new Map<string, string | null>();
  const seen = new Set([id]);
  const queue: [string, string | null][] = [[id, null]];
  while (queue.length) {
    const [cur, via] = queue.shift()!;
    for (const e of g.edges) {
      const n = e.target === cur && !seen.has(e.source) ? byId.get(e.source) : undefined;
      if (!n) continue;
      seen.add(n.id);
      if (n.kind === "feature") found.set(n.id, via);
      else queue.push([n.id, via ?? n.name]);
    }
  }
  return [...found].map(([fid, via]) => ({ node: byId.get(fid)!, via }));
}
