import { CircleDashed, CircleCheck, CircleAlert, CircleX, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { humanize } from "@/lib/format";
import type { Confidence, Criticality, Health, IncidentState, RequestStatus, Severity } from "@/types/api";

type Tone = "healthy" | "degraded" | "unavailable" | "compromised" | "unknown" | "accent" | "neutral";
const TONES: Record<Tone, string> = {
  healthy: "bg-healthy-soft text-healthy border-healthy/25",
  degraded: "bg-degraded-soft text-degraded border-degraded/25",
  unavailable: "bg-unavailable-soft text-unavailable border-unavailable/25",
  compromised: "bg-compromised-soft text-compromised border-compromised/25",
  unknown: "bg-unknown-soft text-unknown border-unknown/30 border-dashed",
  accent: "bg-accent-soft text-accent border-accent/25",
  neutral: "bg-surface-2 text-muted border-border",
};

export function Badge({ tone = "neutral", children, icon, title }: {
  tone?: Tone; children: ReactNode; icon?: ReactNode; title?: string;
}) {
  return (
    <span title={title} className={cx(
      "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-xs font-medium",
      TONES[tone],
    )}>
      {icon}
      {children}
    </span>
  );
}

const HEALTH_ICON: Record<Health, ReactNode> = {
  healthy: <CircleCheck size={12} aria-hidden />,
  degraded: <CircleAlert size={12} aria-hidden />,
  unavailable: <CircleX size={12} aria-hidden />,
  compromised: <ShieldAlert size={12} aria-hidden />,
  unknown: <CircleDashed size={12} aria-hidden />,
};

/** Health always shows icon + word, so meaning never depends on colour alone. */
export function HealthBadge({ health }: { health: Health | null | undefined }) {
  const h = health ?? "unknown";
  return <Badge tone={h} icon={HEALTH_ICON[h]}>{h}</Badge>;
}

const STATE_TONE: Record<IncidentState, Tone> = {
  alert: "degraded", suspected: "degraded", confirmed: "unavailable", resolved: "healthy", closed: "neutral",
};
export function IncidentStateBadge({ state }: { state: IncidentState }) {
  return <Badge tone={STATE_TONE[state]}>{state}</Badge>;
}

const SEV_TONE: Record<Severity, Tone> = {
  info: "neutral", low: "neutral", medium: "degraded", high: "unavailable", critical: "unavailable",
};
export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge tone={SEV_TONE[severity]}>{severity === "critical" ? "SEV critical" : severity}</Badge>;
}

const CRIT_TONE: Record<Criticality, Tone> = {
  low: "neutral", medium: "neutral", high: "degraded", critical: "unavailable",
};
export function CriticalityBadge({ value }: { value: Criticality }) {
  return <Badge tone={CRIT_TONE[value]}>{value}</Badge>;
}

const CONF_TONE: Record<Confidence, Tone> = { verified: "healthy", declared: "neutral", inferred: "unknown" };
export function ConfidenceBadge({ value }: { value: Confidence }) {
  return <Badge tone={CONF_TONE[value]} title="Weakest relationship confidence along the path">{value}</Badge>;
}

const REQ_TONE: Record<RequestStatus, Tone> = {
  proposed: "accent", approved: "accent", queued: "accent", executing: "accent",
  succeeded: "healthy", failed: "unavailable", rejected: "neutral", cancelled: "neutral",
  dry_run_complete: "neutral",
};
export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <Badge tone={REQ_TONE[status]}>{humanize(status)}</Badge>;
}

/** Labels where data came from, so fixtures or unavailable sources are never mistaken for live data. */
export function SourceTag({ kind }: { kind: "live" | "fixture" | "unavailable" | "stale" }) {
  const map = { live: "healthy", fixture: "accent", unavailable: "unavailable", stale: "unknown" } as const;
  return <Badge tone={map[kind]}>{kind === "live" ? "live API" : kind}</Badge>;
}
