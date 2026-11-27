"use client";

import { Badge } from "@/components/ui/badges";
import { Mono, PageHeader, Panel } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { relTime } from "@/lib/format";
import { api } from "@/services/api";

const TEST_WINDOW_DAYS = 90;
const ACTION = { disable: "turn off", enable: "turn on", set_value: "set value" };

/**
 * A playbook here is the set of declared fallbacks per feature: the behaviour the application
 * already implements, the Flagsmith change that triggers it, and when it was last exercised.
 */
export function PlaybooksPage({ ws }: { ws: string }) {
  const data = useApi(async () => {
    const [features, fallbacks, resources] = await Promise.all([api.features(ws), api.fallbacks(ws), api.resources(ws)]);
    return { features, fallbacks, resources };
  }, [ws]);

  return (
    <div>
      <PageHeader title="Backups by service"
        description={`Validated fallbacks grouped by feature. A fallback not tested in ${TEST_WINDOW_DAYS} days is flagged; FlagMesh does not test fallbacks for you.`} />
      <AsyncBlock state={data} isEmpty={(d) => d.fallbacks.length === 0}
        empty={<EmptyState title="No fallbacks declared">Declare fallbacks with <Mono>POST /features/&#123;key&#125;/fallbacks</Mono>. Without them, incidents can be analysed but not mitigated.</EmptyState>}>
        {(d) => {
          const resKey = new Map(d.resources.map((r) => [r.id, r.key]));
          const cutoff = (data.fetchedAt?.getTime() ?? 0) - TEST_WINDOW_DAYS * 86400_000;
          return (
            <div className="grid gap-4 lg:grid-cols-2">
              {d.features.filter((f) => d.fallbacks.some((fb) => fb.feature_id === f.id)).map((f) => (
                <Panel key={f.id} title={<span>{f.name} <Mono className="ml-1 text-subtle">{f.flagsmith_feature_name ?? "not linked"}</Mono></span>} padded={false}>
                  <ul className="divide-y divide-border">
                    {d.fallbacks.filter((fb) => fb.feature_id === f.id).map((fb) => {
                      const tested = fb.last_tested_at && new Date(fb.last_tested_at).getTime() > cutoff;
                      return (
                        <li key={fb.id} className="space-y-1 px-4 py-3 text-sm">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{fb.name}</span>
                            <Badge>{ACTION[fb.action_type]}{fb.action_type === "set_value" ? ` = ${String(fb.target_value)}` : ""}</Badge>
                            <Mono className="text-muted">{fb.environment_name || fb.environment_key}</Mono>
                          </div>
                          <p className="text-muted">{fb.expected_behavior}</p>
                          <p className="text-xs text-subtle">
                            {fb.mitigates_resource_id ? <>for failures of <Mono>{resKey.get(fb.mitigates_resource_id) ?? "?"}</Mono> · </> : "general fallback · "}
                            {tested ? <span className="text-healthy">tested {relTime(fb.last_tested_at)}</span>
                              : <span className="text-degraded">{fb.last_tested_at ? `last tested ${relTime(fb.last_tested_at)}` : "never tested"}</span>}
                            {fb.test_evidence_url && <> · <a className="text-accent hover:underline" href={fb.test_evidence_url} target="_blank" rel="noreferrer">test evidence</a></>}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </Panel>
              ))}
            </div>
          );
        }}
      </AsyncBlock>
    </div>
  );
}
