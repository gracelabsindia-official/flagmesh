"use client";

import { useSearchParams } from "next/navigation";
import { ArrowUpRight, CheckCircle2, RefreshCw } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { vendorLogo } from "@/lib/logos";
import { api } from "@/services/api";

// Always on until the signed-in email is a member of the workspace's Slack: approvals and alerts
// reach people there by email. Unknown (Slack could not answer) still asks: never assume joined.

export function JoinSlackBanner({ ws }: { ws: string }) {
  const welcome = useSearchParams().get("welcome") === "1";
  const me = useApi(() => api.slackMe(ws), [ws]);
  const s = me.data;
  if (!s || s.joined === true || (!s.connected && !s.invite_url)) return null;
  const unknown = s.connected && s.joined === null;
  return (
    <div role="status" className={cx("mb-5 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3",
      welcome ? "border-accent bg-accent-soft" : "border-border bg-surface shadow-1")}>
      <BrandTile logo={vendorLogo("slack")} name="Slack" size="sm" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">{welcome ? "You're in. One more step: join Slack with this same email" : "Join Slack with the email you sign in with"}</p>
        <p className="text-muted">
          {unknown ? "Slack did not answer, so we can't tell yet if you're there. " : "You're not in the team's Slack yet. "}
          Approvals, alerts and incident updates arrive there.
        </p>
      </div>
      <div className="flex items-center gap-2">
        {s.invite_url && (
          <a href={s.invite_url} target="_blank" rel="noopener noreferrer"
            className="fm-chunky inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-sm font-semibold text-accent-fg hover:bg-accent-hover">
            Join Slack <ArrowUpRight size={14} aria-hidden />
          </a>
        )}
        <button type="button" onClick={me.reload}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3 text-sm hover:bg-surface-2">
          {me.loading ? <RefreshCw size={14} className="animate-spin" aria-hidden /> : <CheckCircle2 size={14} aria-hidden />}
          I&apos;ve joined
        </button>
      </div>
    </div>
  );
}
