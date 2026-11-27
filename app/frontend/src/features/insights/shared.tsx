import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, ExternalLink, Wrench } from "lucide-react";

import { Badge } from "@/components/ui/badges";
import type { VendorStatus } from "@/services/api";

/** Minutes as people say them. `null` means not enough data, never zero. */
export function fmtMinutes(m: number | null | undefined): string {
  if (m === null || m === undefined) return "Not enough data";
  if (m < 1) return "Under 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const r = Math.round(m % 60);
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  const d = m / 1440;
  return `${d < 10 ? d.toFixed(1) : Math.round(d)} days`;
}

export function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? "Not enough data" : `${Math.round(v * 100)}%`;
}

const INDICATOR: Record<VendorStatus["indicator"], { tone: "healthy" | "degraded" | "unavailable" | "accent" | "unknown"; label: string; icon: ReactNode }> = {
  none: { tone: "healthy", label: "Operational", icon: <CircleCheck size={12} aria-hidden /> },
  minor: { tone: "degraded", label: "Minor issues", icon: <CircleAlert size={12} aria-hidden /> },
  major: { tone: "unavailable", label: "Major outage", icon: <CircleX size={12} aria-hidden /> },
  critical: { tone: "unavailable", label: "Critical outage", icon: <CircleX size={12} aria-hidden /> },
  maintenance: { tone: "accent", label: "Maintenance", icon: <Wrench size={12} aria-hidden /> },
  unknown: { tone: "unknown", label: "Unknown", icon: <CircleDashed size={12} aria-hidden /> },
};

export function VendorBadge({ indicator }: { indicator: VendorStatus["indicator"] }) {
  const i = INDICATOR[indicator] ?? INDICATOR.unknown;
  return <Badge tone={i.tone} icon={i.icon}>{i.label}</Badge>;
}

export const isTroubled = (v: VendorStatus) => v.indicator === "minor" || v.indicator === "major" || v.indicator === "critical";

/** Where a published number comes from. Always visible next to the number. */
export function Source({ source, url }: { source: string; url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-subtle hover:text-accent hover:underline">
      {source} <ExternalLink size={11} aria-hidden />
    </a>
  );
}

export function Metric({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-healthy" : tone === "warn" ? "text-degraded" : tone === "bad" ? "text-unavailable" : "text-fg";
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface p-4 shadow-1">
      <div className="text-xs font-medium uppercase tracking-wide text-subtle">{label}</div>
      <div className={`tnum mt-2 text-2xl font-semibold leading-tight tracking-tight ${color}`}>{value}</div>
      {note && <div className="mt-1.5 text-xs text-muted">{note}</div>}
    </div>
  );
}
