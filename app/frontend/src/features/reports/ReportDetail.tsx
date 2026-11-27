"use client";

import { ArrowLeft, Check, Copy, Link2, Link2Off, Mail, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Input, Select } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { relTime } from "@/lib/format";
import { ApiError, api } from "@/services/api";

import { PrintButton } from "./PrintButton";
import { ReportView } from "./ReportView";

/** A generated report with its share, send and PDF actions. */
export function ReportDetail({ ws, id }: { ws: string; id: string }) {
  const st = useApi(() => api.report(ws, id), [ws, id]);
  const alerts = useApi(() => api.alerts(ws), [ws]);
  const me = useApi(() => api.me(ws), [ws]);
  const canShare = me.data?.permissions.includes("report.share") ?? false;
  const [days, setDays] = useState(7);
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const r = st.data;
  const link = r?.share_token && typeof window !== "undefined" ? `${window.location.origin}/r/${r.share_token}` : null;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); st.reload(); }
    catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Something went wrong." }); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Link href={`/w/${ws}/reports`} className="mr-auto inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft size={14} aria-hidden />Reports</Link>
        <PrintButton />
      </div>
      {r && me.data && !canShare && (
        <p className="mx-auto mb-4 max-w-4xl rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm text-muted print:hidden">Your role reads and prints reports. Sharing a link or sending it outside FlagMesh is for leadership, incident commanders and admins.</p>
      )}
      {r && canShare && (
        <div className="mx-auto mb-4 max-w-4xl space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-1 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Share</span>
            {r.shared && link ? (
              <>
                <code className="min-w-0 flex-1 truncate rounded-md bg-surface-2 px-2 py-1.5 text-xs">{link}</code>
                <Button size="sm" onClick={() => { void navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}{copied ? "Copied" : "Copy"}</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.unshareReport(ws, id), "Link turned off. It stops working now.")}><Link2Off size={13} aria-hidden />Turn off</Button>
                <span className="w-full text-xs text-subtle">Anyone with the link can read this report until {r.share_expires_at ? new Date(r.share_expires_at).toLocaleDateString() : ""} · {r.views} view{r.views === 1 ? "" : "s"}. No sign-in, read-only, nothing else in the workspace is visible.</span>
              </>
            ) : (
              <>
                <Select aria-label="Link lasts" className="w-36!" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                  <option value={1}>For 1 day</option><option value={7}>For 7 days</option><option value={30}>For 30 days</option><option value={90}>For 90 days</option>
                </Select>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => api.shareReport(ws, id, days), "Link created.")}><Link2 size={13} aria-hidden />Create a read-only link</Button>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Send</span>
            <Input aria-label="Email addresses" className="min-w-0 flex-1" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="cfo@company.com, board@company.com" />
            <Button size="sm" disabled={busy || !alerts.data?.capabilities.email || !emails.includes("@")} title={alerts.data?.capabilities.email_note ?? undefined}
              onClick={() => run(() => api.sendReport(ws, id, "email", emails.split(/[,\s;]+/).filter(Boolean)), "Emailed with a read-only link.")}><Mail size={13} aria-hidden />Email</Button>
            <Button size="sm" disabled={busy || !alerts.data?.capabilities.slack} title={alerts.data?.capabilities.slack ? "Direct message to you" : "An admin connects Slack first"}
              onClick={() => run(() => api.sendReport(ws, id, "slack", ["me"]), "Sent to you on Slack.")}><MessageSquare size={13} aria-hidden />Slack me</Button>
          </div>
          {alerts.data?.capabilities.local_inbox && <p className="text-xs text-subtle">Local demo: email goes to the <a className="text-accent hover:underline" href="http://localhost:8025" target="_blank" rel="noreferrer">local inbox</a>.</p>}
          {msg && <p role="status" className={msg.ok ? "text-sm text-healthy" : "text-sm text-unavailable"}>{msg.text}</p>}
          <p className="text-xs text-subtle">Generated {relTime(r.created_at)}. Every share, send and view is in the activity log.</p>
        </div>
      )}
      <AsyncBlock state={{ ...st, data: st.data?.snapshot ?? null }}>{(snap) => <ReportView r={snap} />}</AsyncBlock>
    </div>
  );
}
