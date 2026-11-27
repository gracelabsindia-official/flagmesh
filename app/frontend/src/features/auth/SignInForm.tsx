"use client";

import { useActionState, useState } from "react";
import { AlertCircle, ArrowRight, ChevronDown, Eye, EyeOff, KeyRound } from "lucide-react";

import { passwordSignIn, tokenSignIn, type SignInState } from "@/app/login/actions";
import { cx } from "@/lib/cx";

const INPUT = "h-10 w-full rounded-xl border border-border-strong bg-surface px-3.5 text-sm text-fg shadow-1 outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-subtle focus:border-accent focus:shadow-[0_0_0_4px_var(--accent-soft)]";

function Spinner() {
  return <span className="fm-spin size-4 rounded-full border-2 border-current border-r-transparent" aria-hidden />;
}

function FormError({ message }: { message: string }) {
  // Keyed by message so the shake replays on each new error.
  return (
    <p key={message} role="alert" className="fm-shake flex items-start gap-2 rounded-xl border border-unavailable/25 bg-unavailable-soft px-3 py-2.5 text-sm text-unavailable">
      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />{message}
    </p>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState<SignInState, FormData>(passwordSignIn, { error: null });
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor="email" className="block text-[13px] font-medium">Work email</label>
        <input id="email" name="email" type="email" autoComplete="username" placeholder="you@company.com" required className={INPUT} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password" className="block text-[13px] font-medium">Password</label>
        <div className="relative">
          <input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required className={cx(INPUT, "pr-11")} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
            className="absolute inset-y-0 right-1 my-auto inline-flex size-9 items-center justify-center rounded-lg text-subtle transition-colors hover:text-fg">
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>
      {state.error && <FormError message={state.error} />}
      <button type="submit" disabled={pending}
        className="fm-chunky group inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[0.95rem] font-semibold text-accent-fg hover:bg-accent-hover disabled:cursor-wait disabled:opacity-80">
        {pending ? <><Spinner /> Signing in…</> : <>Sign in <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden /></>}
      </button>
    </form>
  );
}

export function TokenSection() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<SignInState, FormData>(tokenSignIn, { error: null });
  return (
    <div className="rounded-xl border border-border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="token-panel"
        className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left text-sm text-muted transition-colors hover:text-fg">
        <KeyRound size={15} aria-hidden />
        <span className="flex-1">Break-glass or API token</span>
        <ChevronDown size={15} aria-hidden className={cx("transition-transform duration-300", open && "rotate-180")} />
      </button>
      <div id="token-panel" className={cx("grid transition-[grid-template-rows] duration-300 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">
          <form action={action} className="space-y-3 px-3.5 pb-4" inert={!open}>
            <p className="text-xs text-subtle">Works even when your identity provider is down. Every use is audited.</p>
            <input name="workspace" aria-label="Workspace" autoComplete="organization" placeholder="Workspace, e.g. acme" required className={INPUT} />
            <input name="token" aria-label="API token" type="password" autoComplete="off" placeholder="fm_…" required className={INPUT} />
            {state.error && <FormError message={state.error} />}
            <button type="submit" disabled={pending}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface text-sm font-medium transition-colors hover:bg-surface-2 disabled:opacity-70">
              {pending ? "Verifying…" : "Sign in with token"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
