// Time formatting. Absolute timestamps are always available (title/tooltip) next to relative.

const ABS = new Intl.DateTimeFormat("en-GB", {
  year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit",
  second: "2-digit", timeZone: "UTC", hour12: false,
});

export function absTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  return `${ABS.format(new Date(ensureZ(iso)))} UTC`;
}

export function relTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.round((now - new Date(ensureZ(iso)).getTime()) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return "just now";
  const unit = abs < 60 ? [abs, "s"] : abs < 3600 ? [Math.round(abs / 60), "m"]
    : abs < 86400 ? [Math.round(abs / 3600), "h"] : [Math.round(abs / 86400), "d"];
  return s >= 0 ? `${unit[0]}${unit[1]} ago` : `in ${unit[0]}${unit[1]}`;
}

/** The API returns UTC; SQLite-backed dev servers may omit the offset. */
function ensureZ(iso: string): string {
  return /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
}

export function formatState(s: { enabled?: boolean; value?: unknown } | null | undefined): string {
  if (!s) return "-";
  const v = s.value === null || s.value === undefined || s.value === "" ? "" : ` · ${String(s.value)}`;
  return `${s.enabled ? "on" : "off"}${v}`;
}

export function humanize(s: string): string {
  return s.replace(/_/g, " ");
}
