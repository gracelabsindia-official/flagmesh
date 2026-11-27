import { ArrowRight, Info, TriangleAlert } from "lucide-react";

import { Badge, ConfidenceBadge, CriticalityBadge, HealthBadge } from "@/components/ui/badges";
import { Mono, Panel } from "@/components/ui/primitives";
import { relTime } from "@/lib/format";
import type { AffectedFeature, BlastRadius } from "@/types/api";

function Path({ f }: { f: AffectedFeature }) {
  return (
    <ol aria-label={`Dependency path for ${f.key}`} className="flex flex-wrap items-center gap-1 text-xs">
      {f.path.map((s, i) => (
        <li key={`${s.key}-${i}`} className="flex items-center gap-1">
          {i > 0 && <ArrowRight size={11} className="text-subtle" aria-label="depends on" />}
          <span className="rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 font-mono">{s.key}</span>
          <span className="sr-only">({s.kind})</span>
        </li>
      ))}
    </ol>
  );
}

function FallbackList({ f }: { f: AffectedFeature }) {
  if (f.fallbacks.length === 0) {
    return <Badge tone="unavailable" icon={<TriangleAlert size={11} aria-hidden />}>no declared fallback</Badge>;
  }
  return (
    <ul className="space-y-1.5">
      {f.fallbacks.map((fb) => (
        <li key={fb.id} className="text-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{fb.name}</span>
            <Mono className="text-muted">{fb.environment_name || fb.environment_key}</Mono>
            {fb.tested_recently
              ? <Badge tone="healthy">tested {relTime(fb.last_tested_at)}</Badge>
              : <Badge tone="unknown">{fb.last_tested_at ? `last tested ${relTime(fb.last_tested_at)}` : "never tested"}</Badge>}
          </div>
          <p className="text-xs text-muted">{fb.expected_behavior}</p>
        </li>
      ))}
    </ul>
  );
}

export function BlastRadiusView({ data }: { data: BlastRadius }) {
  const g = data.gaps;
  const gapRows: [string, string[]][] = [
    ["Affected features without a fallback", g.features_without_fallback],
    ["Affected features not linked to Flagsmith", g.features_without_flagsmith_link],
    ["Affected resources without an owner", g.unowned_resources],
    ["Relationships not verified in 90 days", g.stale_edges],
    ["Registered features with no declared dependencies", g.unmapped_features],
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-muted">
        <Info size={15} className="mt-0.5 shrink-0" aria-hidden />
        <p>{data.coverage_note}{data.truncated && ` Traversal stopped at depth ${data.max_depth}; deeper dependents are not shown.`}</p>
      </div>

      <Panel title={`Affected features (${data.features.length})`} padded={false}>
        {data.features.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted">No declared feature depends on these resources. That is not proof of no impact, check the coverage gaps.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.features.map((f) => (
              <li key={f.id} className="grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{f.name}</span>
                    <CriticalityBadge value={f.criticality} />
                    <ConfidenceBadge value={f.path_confidence} />
                    {f.depth > 1 && <Badge>transitive · depth {f.depth}</Badge>}
                  </div>
                  <Path f={f} />
                  <div className="text-xs text-subtle">
                    Owner {f.owner_team ?? <span className="text-degraded">unassigned</span>} · Flagsmith{" "}
                    {f.flagsmith_feature_name ? <Mono>{f.flagsmith_feature_name}</Mono> : <span className="text-degraded">not linked</span>}
                  </div>
                </div>
                <FallbackList f={f} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Affected resources (${data.resources.length})`} padded={false}>
          <ul className="divide-y divide-border text-sm">
            {data.resources.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-4 py-2">
                <div className="min-w-0">
                  <Mono>{r.key}</Mono>
                  <span className="ml-2 text-xs text-subtle">{r.kind.replace(/_/g, " ")} · {r.direct ? "origin" : `depth ${r.depth}`}</span>
                </div>
                <HealthBadge health={r.health} />
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Coverage gaps">
          <ul className="space-y-2 text-sm">
            {gapRows.map(([label, items]) => (
              <li key={label}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">{label}</span>
                  <Badge tone={items.length ? "degraded" : "neutral"}>{items.length}</Badge>
                </div>
                {items.length > 0 && (
                  <p className="mt-0.5 truncate font-mono text-xs text-subtle" title={items.join(", ")}>{items.join(", ")}</p>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
