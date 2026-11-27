"use client";

import { BellRing, CheckCircle2, Mail, MessageSquare, Plus, Send, Trash2, TriangleAlert, Users } from "lucide-react";
import { useState } from "react";

import { Dialog, Field, Input, Select } from "@/components/ui/forms";
import { Button } from "@/components/ui/primitives";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { relTime } from "@/lib/format";
import { ApiError, api } from "@/services/api";
import type { AlertChannel, AlertsState } from "@/types/api";

const CH: Record<AlertChannel, { label: string; icon: typeof Mail; about: string }> = {
  email: { label: "Email", icon: Mail, about: "To your inbox or any address" },
  slack: { label: "Slack", icon: MessageSquare, about: "A direct message or a channel" },
  teams: { label: "Microsoft Teams", icon: Users, about: "A channel, through a Workflows webhook" },
};
const DEFAULT_EVENTS = ["incident_opened", "backup_applied", "incident_resolved", "request_answered"];
const SEV = [["critical", "Critical only"], ["high", "High and critical"], ["medium", "Medium and up"], ["all", "Every incident"]] as const;

function RuleDialog({ ws, caps, start, onClose, onSaved }: { ws: string; caps: AlertsState["capabilities"]; start: AlertChannel; onClose: () => void; onSaved: (m: string) => void }) {
  const [channel, setChannel] = useState<AlertChannel>(start);
  const [target, setTarget] = useState("");
  const [events, setEvents] = useState<string[]>(DEFAULT_EVENTS);
  const [sev, setSev] = useState("high");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const sub = await api.subscribe(ws, { channel, target: target.trim() || undefined, events, min_severity: sev });
      await api.testAlert(ws, sub.id);
      onSaved("Alert rule added. A test message is on its way.");
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not add the rule."); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title="New alert rule"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !events.length || (channel === "teams" && !target.trim())} onClick={save}><BellRing size={14} aria-hidden /> Add and send a test</Button></>}>
      <div className="space-y-4">
        <Field label="Channel" htmlFor="al-ch">
          <Select id="al-ch" value={channel} onChange={(e) => setChannel(e.target.value as AlertChannel)}>
            {(Object.keys(CH) as AlertChannel[]).map((c) => <option key={c} value={c} disabled={(c === "slack" && !caps.slack) || (c === "teams" && !caps.shared_channels)}>{CH[c].label}{c === "slack" && !caps.slack ? " (an admin connects Slack first)" : ""}</option>)}
          </Select>
        </Field>
        <Field label={channel === "email" ? "Send to" : channel === "slack" ? "Where" : "Webhook URL"} htmlFor="al-target"
          hint={channel === "email" ? "Empty sends to you." : channel === "slack" ? (caps.shared_channels ? "Empty sends you a direct message. Or a channel ID like C0123…" : "A direct message to you. Your role does not post to shared channels.") : "Stored encrypted and never shown again."}>
          <Input id="al-target" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={channel === "email" ? caps.my_email : channel === "slack" ? "C0123456789" : "https://…webhook.office.com/…"} />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Notify when</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {caps.events.map((e) => (
              <label key={e.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={events.includes(e.id)} onChange={() => setEvents((x) => x.includes(e.id) ? x.filter((y) => y !== e.id) : [...x, e.id])} />{e.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="For incidents of" htmlFor="al-sev"><Select id="al-sev" value={sev} onChange={(e) => setSev(e.target.value)}>{SEV.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        {error && <p role="alert" className="text-sm text-unavailable">{error}</p>}
      </div>
    </Dialog>
  );
}

/** Each person's alerts: channel cards with one-click setup, a rules table and a delivery log. */
export function AlertsPanel({ ws }: { ws: string }) {
  const st = useApi(() => api.alerts(ws), [ws], { pollMs: 20000 });
  const [dialog, setDialog] = useState<AlertChannel | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const d = st.data;
  const caps = d?.capabilities;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); st.reload(); }
    catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : "Something went wrong." }); }
    finally { setBusy(false); }
  };
  const quick = (c: AlertChannel) => run(async () => {
    const sub = await api.subscribe(ws, { channel: c, events: DEFAULT_EVENTS, min_severity: "high" });
    await api.testAlert(ws, sub.id);
  }, c === "email" ? "Email alerts on. A test email is on its way." : "Slack alerts on. Check Slack for a test message.");
  const ready = (c: AlertChannel) => (c === "teams" ? caps?.shared_channels : c === "email" ? caps?.email : caps?.slack);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(CH) as AlertChannel[]).map((c) => {
          const C = CH[c];
          const n = d?.subscriptions.filter((s) => s.channel === c).length ?? 0;
          return (
            <div key={c} className="rounded-xl border border-border bg-surface p-4 shadow-1">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 items-center justify-center rounded-lg bg-accent-soft text-accent"><C.icon size={16} aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{C.label}</span><span className="block truncate text-xs text-muted">{C.about}</span></span>
                <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium", n ? "bg-healthy-soft text-healthy" : "bg-surface-2 text-muted")}>{n ? `${n} on` : ready(c) ? "Off" : c === "teams" ? "Not for your role" : "Not connected"}</span>
              </div>
              <div className="mt-3 flex gap-2">
                {c !== "teams" && !n
                  ? <Button size="sm" variant="primary" disabled={busy || !ready(c)} title={c === "slack" && !caps?.slack ? "An admin connects Slack under Integrations first" : caps?.email_note ?? undefined} onClick={() => quick(c)}>{c === "email" ? "Email me" : "Slack me"}</Button>
                  : <Button size="sm" disabled={busy || !caps || !ready(c)} onClick={() => setDialog(c)}><Plus size={13} aria-hidden /> {n ? "Add rule" : "Set up"}</Button>}
              </div>
            </div>
          );
        })}
      </div>
      {msg && <p role="status" className={cx("flex items-center gap-1.5 text-sm", msg.ok ? "text-healthy" : "text-unavailable")}>{msg.ok ? <CheckCircle2 size={14} aria-hidden /> : <TriangleAlert size={14} aria-hidden />}{msg.text}</p>}

      <section className="rounded-xl border border-border bg-surface shadow-1">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Your alert rules</h2>
          <Button size="sm" className="ml-auto" disabled={!caps} onClick={() => setDialog("email")}><Plus size={13} aria-hidden /> New rule</Button>
        </div>
        {d && d.subscriptions.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">No alerts yet. &quot;Email me&quot; above takes one click.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-subtle"><tr className="border-b border-border"><th className="px-4 py-2 font-medium">Channel</th><th className="hidden px-4 py-2 font-medium md:table-cell">Events</th><th className="hidden px-4 py-2 font-medium sm:table-cell">Last sent</th><th className="px-4 py-2 font-medium">On</th><th className="w-24" /></tr></thead>
              <tbody className="divide-y divide-border">
                {d?.subscriptions.map((s) => {
                  const C = CH[s.channel];
                  return (
                    <tr key={s.id}>
                      <td className="max-w-0 px-4 py-2.5"><span className="flex items-center gap-2"><C.icon size={14} aria-hidden className="shrink-0 text-accent" /><span className="truncate"><span className="font-medium">{C.label}</span> · {s.target}</span></span></td>
                      <td className="hidden max-w-0 px-4 py-2.5 text-xs text-muted md:table-cell"><span className="line-clamp-1">{s.events.length} events · {SEV.find(([v]) => v === s.min_severity)?.[1]}</span></td>
                      <td className="hidden whitespace-nowrap px-4 py-2.5 text-xs sm:table-cell">{s.last_error ? <span className="text-unavailable">Failed</span> : <span className="text-muted">{relTime(s.last_sent_at)}</span>}</td>
                      <td className="px-4 py-2.5"><input type="checkbox" aria-label={`${C.label} alerts on`} checked={s.enabled} onChange={() => run(() => api.changeAlert(ws, s.id, { enabled: !s.enabled }), s.enabled ? "Paused." : "Back on.")} /></td>
                      <td className="whitespace-nowrap pr-3 text-right">
                        <Button size="sm" variant="ghost" aria-label="Send a test" disabled={busy} onClick={() => run(() => api.testAlert(ws, s.id).then((r) => { if (!r.ok) throw new ApiError(400, "test", r.error ?? "Test failed"); }), "Test sent.")}><Send size={13} aria-hidden /></Button>
                        <Button size="sm" variant="ghost" aria-label="Remove alert" disabled={busy} onClick={() => run(() => api.removeAlert(ws, s.id), "Removed.")}><Trash2 size={13} aria-hidden /></Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {d && d.deliveries.length > 0 && (
        <section className="rounded-xl border border-border bg-surface shadow-1">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Delivery log</h2>
          <ul className="divide-y divide-border text-sm">
            {d.deliveries.slice(0, 8).map((x) => (
              <li key={x.id} className="flex items-center gap-2.5 px-4 py-2">
                {x.ok ? <CheckCircle2 size={14} aria-label="Delivered" className="shrink-0 text-healthy" /> : <TriangleAlert size={14} aria-label="Failed" className="shrink-0 text-unavailable" />}
                <span className="min-w-0 flex-1 truncate">{x.summary}</span>
                <span className="hidden shrink-0 text-xs text-subtle sm:inline">{CH[x.channel].label} · {relTime(x.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {caps?.local_inbox && <p className="text-xs text-subtle">Local demo: email lands in the <a className="text-accent hover:underline" href="http://localhost:8025" target="_blank" rel="noreferrer">local inbox</a> and never leaves this machine.</p>}
      {dialog && caps && <RuleDialog ws={ws} caps={caps} start={dialog} onClose={() => setDialog(null)} onSaved={(m) => { setDialog(null); setMsg({ ok: true, text: m }); st.reload(); }} />}
    </div>
  );
}
