import { describe, expect, it } from "vitest";

import { featuresUsing } from "@/features/registry/dependents";
import type { Graph, GraphNode } from "@/types/api";

const node = (id: string, kind: string): GraphNode =>
  ({ id, kind, key: id, name: id, owner_team: null, criticality: "high", health: null });
const edge = (source: string, target: string) =>
  ({ id: `${source}>${target}`, source, target, confidence: "declared" as const, provenance: "manual", stale: false, evidence_url: null });

// ai_summary -> summarizer -> vendor; doc_enrich -> summarizer; search -> search-svc
const g: Graph = {
  nodes: [node("ai_summary", "feature"), node("doc_enrich", "feature"), node("search", "feature"),
    node("summarizer", "resource"), node("vendor", "resource"), node("search-svc", "resource")],
  edges: [edge("ai_summary", "summarizer"), edge("doc_enrich", "summarizer"),
    edge("summarizer", "vendor"), edge("search", "search-svc")],
};

describe("featuresUsing", () => {
  it("finds features that need a vendor through another service", () => {
    const got = featuresUsing(g, "vendor").map((f) => [f.node.id, f.via]);
    expect(got).toEqual([["ai_summary", "summarizer"], ["doc_enrich", "summarizer"]]);
  });
  it("marks direct dependents with no via", () => {
    expect(featuresUsing(g, "summarizer").map((f) => f.via)).toEqual([null, null]);
  });
  it("returns nothing for a service no feature needs", () => {
    expect(featuresUsing(g, "nothing")).toEqual([]);
  });
});
