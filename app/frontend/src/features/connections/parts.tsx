"use client";

import type { ReactNode } from "react";
import { CircleCheck, CircleDashed, CircleX, Clock } from "lucide-react";

import { Badge } from "@/components/ui/badges";

export type Status = "connected" | "off" | "ready" | "soon" | "loading" | "unknown" | "failing" | "received" | "quiet";

const STATUS: Record<Status, ReactNode> = {
  connected: <Badge tone="healthy" icon={<CircleCheck size={12} aria-hidden />}>Connected</Badge>,
  received: <Badge tone="healthy" icon={<CircleCheck size={12} aria-hidden />}>Receiving</Badge>,
  ready: <Badge tone="accent" icon={<CircleCheck size={12} aria-hidden />}>Built in</Badge>,
  off: <Badge tone="neutral">Not connected</Badge>,
  quiet: <Badge tone="unknown" icon={<CircleDashed size={12} aria-hidden />}>Nothing received</Badge>,
  unknown: <Badge tone="unknown" icon={<CircleDashed size={12} aria-hidden />}>Unknown</Badge>,
  failing: <Badge tone="unavailable" icon={<CircleX size={12} aria-hidden />}>Check failed</Badge>,
  soon: <Badge tone="neutral" icon={<Clock size={12} aria-hidden />}>Planned</Badge>,
  loading: <Badge tone="neutral">Checking…</Badge>,
};

export function StatusBadge({ status }: { status: Status }) {
  return <>{STATUS[status]}</>;
}
