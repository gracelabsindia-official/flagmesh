import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { absTime, relTime } from "@/lib/format";

export interface TimelineEntry {
  id: string;
  at: string;
  title: ReactNode;
  body?: ReactNode;
  tone?: "success" | "failure" | "info";
}

const DOT = { success: "bg-healthy", failure: "bg-unavailable", info: "bg-border-strong" };

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {entries.map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden className={cx("absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-surface", DOT[e.tone ?? "info"])} />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium text-fg">{e.title}</span>
            <time dateTime={e.at} title={absTime(e.at)} className="tnum font-mono text-xs text-subtle">
              {absTime(e.at)} · {relTime(e.at)}
            </time>
          </div>
          {e.body && <div className="mt-1 text-sm text-muted">{e.body}</div>}
        </li>
      ))}
    </ol>
  );
}
