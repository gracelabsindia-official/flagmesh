"use client";

import { Mono } from "@/components/ui/primitives";
import { AsyncBlock, EmptyState } from "@/components/ui/states";
import { Timeline } from "@/components/ui/timeline";
import { useApi } from "@/hooks/useApi";
import { humanize } from "@/lib/format";
import { api } from "@/services/api";
import type { AuditEvent, Member } from "@/types/api";

import { usePeople } from "../governance/people";
import { roleName } from "../governance/roles";

// Flagsmith environment API keys are opaque; only show human-readable names.
function envName(v: unknown): string {
  return typeof v === "string" && /[\s_-]/.test(v) && v.length < 40 ? ` (${v})` : "";
}

export function describe(e: AuditEvent): string {
  const d = e.details as Record<string, unknown>;
  switch (e.action) {
    case "incident.transitioned": return `State ${d.from} → ${d.to}${d.note ? `, ${d.note}` : ""}`;
    case "flagsmith.feature_state_changed": return `Flag ${d.feature} changed in Flagsmith and verified${envName(d.environment)}`;
    case "flagsmith.feature_health_posted": return `Feature Health ${d.status ?? ""} for ${d.feature}${d.error ? ` failed: ${d.error}` : ""}`;
    case "request.created": return `Asked: ${d.title} (for ${d.owner_role}s)`;
    case "request.in_progress": return `Picked up request: ${d.title}`;
    case "request.done": case "request.declined": case "request.withdrawn":
      return `Request ${String(d.to)}: ${d.title}${d.comment ? `, ${d.comment}` : ""}`;
    default: return humanize(e.action.replace(".", " "));
  }
}

// Readable names for non-user actors; users are looked up in the workspace's people.
const SYSTEM: Record<string, string> = { "system:executor": "FlagMesh worker", "system:scheduler": "FlagMesh scheduler", "integration:webhook": "Webhook intake", "integration:slack": "Slack" };

/** Who did it, in words: a teammate's name and role, or the FlagMesh part that acted. */
export function actor(e: AuditEvent, people: Member[] | null): { name: string; role: string; slack: boolean } {
  const key = `${e.actor_type}${e.actor_id ? `:${e.actor_id}` : ""}`;
  const user = e.actor_type === "user" ? people?.find((p) => p.id === e.actor_id) : undefined;
  return {
    name: user?.display_name ?? (e.actor_type === "user" ? `former member ${e.actor_id?.slice(0, 6)}` : SYSTEM[key] ?? key),
    role: user ? roleName(user.role) : e.actor_type === "user" ? "user" : "automation",
    slack: String((e.details as Record<string, unknown>)?.comment ?? "").includes("Slack"),
  };
}

export function IncidentTimeline({ ws, incidentId }: { ws: string; incidentId: string }) {
  const state = useApi(() => api.audit(ws, incidentId), [ws, incidentId], { pollMs: 10000 });
  const people = usePeople(ws);
  return (
    <AsyncBlock state={state} isEmpty={(d) => d.length === 0}
      empty={<EmptyState title="No events recorded yet" />}>
      {(events) => (
        <Timeline entries={[...events].reverse().map((e) => ({
          id: String(e.seq),
          at: e.at,
          tone: e.outcome === "failure" ? "failure" : e.outcome === "success" ? "success" : "info",
          title: describe(e),
          body: (() => {
            const a = actor(e, people.data);
            return <span className="text-xs">by <span className="font-medium text-fg">{a.name}</span> ({a.role}{a.slack ? ", via Slack" : ""}) · <Mono className="text-subtle">{e.action}</Mono></span>;
          })(),
        }))} />
      )}
    </AsyncBlock>
  );
}
