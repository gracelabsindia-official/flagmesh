"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, MessageCircleQuestion, Sparkles, X } from "lucide-react";

import { api, ApiError, type AssistantConfig, type ChatTurn } from "@/services/api";
import { cx } from "@/lib/cx";

import { COMMON_FAQ, describe, guideFor, offlineAnswer } from "./guides";

interface Msg extends ChatTurn { page: string; source?: "ai" | "built-in" | "error" }

/** Always-available help: a small launcher bottom-right that opens a panel scoped to the page. */
export function Assistant({ ws }: { ws: string }) {
  const pathname = usePathname();
  const { id, guide } = guideFor(pathname);
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<AssistantConfig | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open || config) return;
    api.assistant(ws).then(setConfig).catch(() => setConfig({ configured: false, can_manage: false, default_models: { anthropic: "", openai_compatible: "" } }));
  }, [open, config, ws]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [msgs, busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if ((e.ctrlKey || e.metaKey) && e.key === "/") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => { if (open) field.current?.focus(); }, [open, config]);

  async function send(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    const history = msgs.filter((m) => m.source !== "error").map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: "user", content: q, page: id }]);
    if (!config?.configured) {
      setMsgs((m) => [...m, { role: "assistant", content: offlineAnswer(guide, q), page: id, source: "built-in" }]);
      return;
    }
    setBusy(true);
    try {
      const { answer } = await api.ask(ws, { page: id, page_context: describe(guide), question: q, history });
      setMsgs((m) => [...m, { role: "assistant", content: answer, page: id, source: "ai" }]);
    } catch (e) {
      const why = e instanceof ApiError ? e.message : "The assistant is unavailable.";
      setMsgs((m) => [...m, { role: "assistant", content: `${why} Built-in answer: ${offlineAnswer(guide, q)}`, page: id, source: "error" }]);
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => { e.preventDefault(); void send(input); };
  const asked = new Set(msgs.filter((m) => m.role === "user").map((m) => m.content));
  const ai = Boolean(config?.configured);
  const suggestions = [...guide.faq.map(([q]) => q), ...COMMON_FAQ.map(([q]) => q)].filter((q) => !asked.has(q)).slice(0, ai ? 3 : 6);

  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="fm-assistant"
        title="Ask about this page (Ctrl+/)"
        className={cx("inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-sm font-medium shadow-1 transition hover:border-border-strong",
          open && "border-accent")}>
        <MessageCircleQuestion size={16} className="text-accent" aria-hidden />
        <span className="hidden sm:inline">Ask</span>
      </button>

      {open && (
        <section id="fm-assistant" role="dialog" aria-label={`Assistant: ${guide.title}`}
          className="fixed inset-x-2 top-[4.5rem] z-50 flex max-h-[min(600px,calc(100dvh-5.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2 sm:inset-x-auto sm:right-4 sm:w-[380px]">
          <header className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Sparkles size={15} className="text-accent" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{guide.title}</div>
              <div className="text-xs text-subtle">
                {config === null ? "Loading…" : config.configured ? `AI answers · ${config.model}` : "Built-in answers · no AI provider configured"}
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="rounded-md p-1 text-muted hover:bg-surface-2"><X size={16} /></button>
          </header>

          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            <div className="rounded-xl bg-surface-2 p-3 text-sm">
              <div className="text-xs font-medium uppercase tracking-wide text-subtle">What this page does</div>
              <p className="mt-1">{guide.purpose}</p>
              {guide.next.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 pl-4 text-muted">{guide.next.map((n) => <li key={n}>{n}</li>)}</ul>
              )}
            </div>

            {msgs.map((m, i) => (
              <div key={i} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cx("max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm",
                  m.role === "user" ? "bg-accent text-accent-fg" : m.source === "error" ? "border border-degraded/30 bg-degraded-soft" : "bg-surface-2")}>
                  {m.content}
                  {m.role === "assistant" && m.page !== id && <div className="mt-1 text-xs text-subtle">about {m.page}</div>}
                </div>
              </div>
            ))}
            {busy && <div className="text-xs text-subtle" aria-live="polite">Thinking…</div>}

            {(msgs.length === 0 || !ai) && suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)}
                    className="rounded-full border border-border px-2.5 py-1 text-left text-xs text-muted hover:border-accent hover:text-fg">{s}</button>
                ))}
              </div>
            )}
          </div>

          {!ai && config !== null && (
            <p className="border-t border-border px-4 py-2.5 text-xs text-subtle">
              Built-in answers about FlagMesh. To ask your own questions, an admin adds an AI provider in Settings, AI assistant.
            </p>
          )}
          {ai && <form onSubmit={submit} className="flex items-end gap-2 border-t border-border p-3">
            <label htmlFor="fm-assistant-input" className="sr-only">Ask a question about this page</label>
            <textarea id="fm-assistant-input" ref={field} value={input} rows={1} maxLength={2000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              placeholder="Ask about this page…"
              onInput={(e) => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 112)}px`; }}
              className="min-h-9 flex-1 resize-none overflow-hidden rounded-lg border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent" />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send"
              className="inline-flex size-9 items-center justify-center rounded-lg bg-accent text-accent-fg disabled:opacity-40"><ArrowUp size={16} /></button>
          </form>}
        </section>
      )}
    </>
  );
}
