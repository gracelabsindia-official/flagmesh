"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowRight, Check, Copy, KeyRound, Mail, X } from "lucide-react";

import { passwordSignIn, tokenSignIn, type SignInState } from "@/app/login/actions";
import { cx } from "@/lib/cx";
import { ICONS, type ProviderInfo } from "@/features/auth/SsoButtons";
import { roleInfo } from "@/features/governance/roles";

const VIEW_NAME = { leadership: "Leadership", oncall: "On-call" } as const;

/** "Home: On-call · Can't: approve backups", from the same role model as Team & access. */
function scopeOf(label: string): string | null {
  const r = roleInfo(label.toLowerCase());
  if (!r) return null;
  const home = `Home: ${r.home.map((h) => VIEW_NAME[h]).join(" + ")}`;
  const no = r.cannot[0];
  return no ? `${home} · Can't: ${no.charAt(0).toLowerCase()}${no.slice(1)}` : home;
}

export interface DemoAccount {
  method: "password" | "token" | "microsoft" | "google" | "oidc";
  label: string;
  note?: string;
  email?: string;
  password?: string;
  workspace?: string;
  token?: string;
}

const SSO_NAME: Record<string, string> = { microsoft: "Microsoft", google: "Google", oidc: "SSO" };
const BTN = "fm-chunky inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-semibold text-accent-fg hover:bg-accent-hover disabled:cursor-wait disabled:opacity-80";

function CopyButton({ value, what }: { value: string; what: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ }
  }
  return (
    <button type="button" onClick={copy} aria-label={`Copy ${what}`} title={`Copy ${what}`}
      className="inline-flex items-center rounded-md p-1 text-subtle transition-colors hover:bg-surface-2 hover:text-fg">
      {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
    </button>
  );
}

/** One demo account: who it is, one button that signs in, and copy buttons for typing it elsewhere. */
function Account({ a }: { a: DemoAccount }) {
  const token = a.method === "token";
  const sso = !token && a.method !== "password";
  const [state, action, pending] = useActionState<SignInState, FormData>(token ? tokenSignIn : passwordSignIn, { error: null });
  const secret = token ? a.token ?? "" : a.password ?? "";

  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink bg-accent-soft font-semibold text-ink [&_svg]:size-4">
          {token ? <KeyRound size={15} /> : sso ? ICONS[a.method] : a.label.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{a.label}</p>
          {a.note && <p className="truncate text-xs text-muted">{a.note}</p>}
          {scopeOf(a.label) && <p className="text-[11px] leading-snug text-subtle">{scopeOf(a.label)}</p>}
        </div>
        {sso ? (
          <a href={`/auth/sso/${a.method}`} className={BTN}>{SSO_NAME[a.method]} <ArrowRight size={14} aria-hidden /></a>
        ) : (
          <form action={action}>
            {token ? (
              <><input type="hidden" name="workspace" value={a.workspace ?? ""} /><input type="hidden" name="token" value={a.token ?? ""} /></>
            ) : (
              <><input type="hidden" name="email" value={a.email ?? ""} /><input type="hidden" name="password" value={a.password ?? ""} /></>
            )}
            <button type="submit" disabled={pending} className={BTN} aria-label={`Sign in as ${a.label}`}>
              {pending ? "Signing in…" : <>Sign in <ArrowRight size={14} aria-hidden /></>}
            </button>
          </form>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center pl-12 font-mono text-xs text-subtle">
        <span className="truncate">{token ? `workspace ${a.workspace}` : a.email}</span>
        <CopyButton value={token ? a.workspace ?? "" : a.email ?? ""} what={token ? "workspace" : "email"} />
        <span aria-hidden className="mx-1">·</span>
        <span className="truncate">{token ? "token" : a.password}</span>
        <CopyButton value={secret} what={token ? "token" : "password"} />
      </div>
      {sso && <p className="mt-1 pl-12 text-xs text-subtle">Enter these on the {SSO_NAME[a.method]} sign-in page.</p>}
      {state.error && (
        <p role="alert" className="mt-2 ml-12 flex items-start gap-1.5 text-xs text-unavailable">
          <AlertCircle size={13} className="mt-px shrink-0" aria-hidden />{state.error}
        </p>
      )}
    </li>
  );
}

type Method = DemoAccount["method"];
// The demo story, when quickstart's four people are configured.
const FLOW: [string, string][] = [
  ["Engineer", "proposes a backup"],
  ["Incident commander", "approves it"],
  ["FlagMesh", "applies it in Flagsmith and checks it"],
];
const METHODS: { id: Method; name: string; icon: ReactNode }[] = [
  { id: "password", name: "Email", icon: <Mail size={18} aria-hidden /> },
  { id: "microsoft", name: "Microsoft", icon: ICONS.microsoft },
  { id: "google", name: "Google", icon: ICONS.google },
  { id: "oidc", name: "SSO", icon: ICONS.oidc },
  { id: "token", name: "Token", icon: <KeyRound size={18} aria-hidden /> },
];

/** What a method without a demo account shows: one quiet line, plus the way in if it exists. */
function NoAccount({ m, configured }: { m: (typeof METHODS)[number]; configured: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center">
      <p className="max-w-[300px] text-sm text-muted">
        {configured
          ? <>There&apos;s no demo user for {m.name} here. You can still sign in with your own {m.name} account.</>
          : <>{m.name} sign-in isn&apos;t connected on this demo yet. Try Email or Token.</>}
      </p>
      {configured && <a href={`/auth/sso/${m.id}`} className={BTN}>Continue with {m.name} <ArrowRight size={14} aria-hidden /></a>}
    </div>
  );
}

/**
 * "Try the demo": a quiet link that opens every sign-in method as a row of tiles. Picking one shows
 * its demo accounts, each signing in with one click. Rendered only when the API returns demo
 * accounts (FLAGMESH_DEMO_ACCOUNTS is set).
 */
export function DemoCredentials({ accounts, providers }: { accounts: DemoAccount[]; providers: ProviderInfo[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Method>(accounts[0]?.method ?? "password");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  if (accounts.length === 0) return null;
  const configured = (m: Method) => m === "password" || m === "token" || providers.some((p) => p.id === m && p.configured);
  const list = accounts.filter((a) => a.method === tab);
  const current = METHODS.find((m) => m.id === tab)!;
  const people = accounts.filter((a) => a.method === "password").length;
  const twoPeople = people >= 2;
  const flow = ["Engineer", "Incident commander"].every((l) => accounts.some((a) => a.label === l));

  return (
    <>
      <p className="mt-2 text-xs text-subtle">
        Trying FlagMesh?{" "}
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
          className="font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
          Use a demo account
        </button>
      </p>

      <dialog ref={ref} onClose={() => setOpen(false)} aria-labelledby="demo-title"
        onClick={(e) => { if (e.target === ref.current) setOpen(false); }}
        className="fm-dialog m-auto w-[calc(100%-2rem)] max-w-[480px] rounded-2xl border-[1.5px] border-ink bg-surface p-0 text-fg shadow-[0_6px_0_var(--ink)]">
        {open && (
          <div className="p-5">
            <div className="flex items-start justify-between gap-4">
              <h2 id="demo-title" className="font-serif text-2xl text-ink">Try the demo</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close"
                className="-mr-1.5 -mt-1 rounded-lg p-1.5 text-subtle transition-colors hover:bg-surface-2 hover:text-fg"><X size={16} /></button>
            </div>
            <p className="mt-1 text-sm text-muted">
              {flow ? `${people} demo people, one per role. Every backup needs two of them:`
                : twoPeople ? "Each role does its part: propose as the Engineer, approve as the Incident commander." : "Pick how to sign in."}
            </p>
            {flow && (
              <ol aria-label="Demo flow" className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] leading-snug">
                {FLOW.map(([who, what], i) => (
                  <li key={who} className="rounded-lg bg-surface-2 px-2 py-1.5">
                    <span className="block font-semibold text-fg">{i + 1}. {who}</span><span className="text-muted">{what}</span>
                  </li>
                ))}
              </ol>
            )}

            <div role="tablist" aria-label="Sign-in method" className="mt-4 grid grid-cols-5 gap-1.5">
              {METHODS.map((m) => {
                const has = accounts.some((a) => a.method === m.id);
                return (
                  <button key={m.id} type="button" role="tab" aria-selected={tab === m.id} aria-controls="demo-panel" onClick={() => setTab(m.id)}
                    className={cx("relative flex flex-col items-center gap-1 rounded-xl border-[1.5px] px-1 pb-1.5 pt-2.5 text-[11px] font-medium transition-colors",
                      tab === m.id ? "border-ink bg-surface text-fg shadow-[0_3px_0_var(--ink)]" : "border-transparent bg-surface-2/70 text-muted hover:text-fg")}>
                    <span className={cx("inline-flex size-5 items-center justify-center [&_svg]:size-[18px]", !has && tab !== m.id && "opacity-50")}>{m.icon}</span>
                    {m.name}
                    {has && <span aria-label="has demo accounts" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-healthy" />}
                  </button>
                );
              })}
            </div>

            <div id="demo-panel" role="tabpanel" aria-label={current.name} className="mt-4 min-h-[120px]">
              {list.length === 0 ? <NoAccount m={current} configured={configured(tab)} /> : (
                <ul className="divide-y divide-border">
                  {list.map((a) => configured(a.method) || a.method === "password" || a.method === "token"
                    ? <Account key={a.method + a.label} a={a} />
                    : <li key={a.label}><NoAccount m={current} configured={false} /></li>)}
                </ul>
              )}
            </div>
            <p className="mt-3 border-t border-border pt-3 text-xs text-subtle">Demo accounts only. Don&apos;t reuse these passwords anywhere.</p>
          </div>
        )}
      </dialog>
    </>
  );
}
