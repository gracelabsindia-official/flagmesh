"use client";

import { Search } from "lucide-react";

import { Select } from "./forms";

/** Shared list filters: a time window and a text search. Filtering happens in the browser. */
export type TimeRange = "24h" | "7d" | "30d" | "all";
const HOURS: Record<TimeRange, number> = { "24h": 24, "7d": 168, "30d": 720, all: Infinity };
export const TIME_LABEL: Record<TimeRange, string> = { "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", all: "Any time" };

export function withinRange(iso: string | null | undefined, range: TimeRange, now = Date.now()): boolean {
  if (range === "all") return true;
  if (!iso) return false;
  const t = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).getTime();
  return now - t <= HOURS[range] * 3_600_000;
}

export function matchesText(q: string, ...fields: (string | null | undefined)[]): boolean {
  const needle = q.trim().toLowerCase();
  return !needle || fields.some((f) => f?.toLowerCase().includes(needle));
}

export function TimeSelect({ value, onChange, label = "Time range" }: { value: TimeRange; onChange: (v: TimeRange) => void; label?: string }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as TimeRange)} className="w-40!">
      {(Object.keys(TIME_LABEL) as TimeRange[]).map((r) => <option key={r} value={r}>{TIME_LABEL[r]}</option>)}
    </Select>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block min-w-0 flex-1 sm:max-w-xs">
      <span className="sr-only">{placeholder}</span>
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-sm placeholder:text-subtle focus:border-accent focus:outline-none" />
    </label>
  );
}
