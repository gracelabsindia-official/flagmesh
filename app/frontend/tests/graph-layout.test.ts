import { describe, expect, it } from "vitest";

import { dependentsOf, layout } from "@/features/graph/layout";
import type { Graph } from "@/types/api";

const node = (id: string, kind: string) => ({ id, kind, key: id, name: id, owner_team: null, criticality: "high", health: null });
const edge = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, confidence: "declared" as const, provenance: "manual", stale: false, evidence_url: null });

const g: Graph = {
  nodes: [node("checkout", "feature"), node("payments", "service"), node("psp", "vendor_api"), node("search", "feature")],
  edges: [edge("checkout", "payments"), edge("payments", "psp")],
};

describe("graph layout", () => {
  it("places dependencies to the right of their deepest dependent", () => {
    const { nodes } = layout(g);
    const layerOf = Object.fromEntries(nodes.map((n) => [n.id, n.layer]));
    expect(layerOf).toMatchObject({ checkout: 0, search: 0, payments: 1, psp: 2 });
  });

  it("terminates on a cycle", () => {
    const cyclic: Graph = { nodes: g.nodes, edges: [...g.edges, edge("psp", "payments")] };
    expect(() => layout(cyclic)).not.toThrow();
  });

  it("finds transitive dependents of a failed dependency", () => {
    expect([...dependentsOf(g, "psp")].sort()).toEqual(["checkout", "payments", "psp"]);
    expect(dependentsOf(g, "psp").has("search")).toBe(false);
  });
});
