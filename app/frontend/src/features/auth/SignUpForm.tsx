"use client";

import { useActionState, useState } from "react";
import { AlertCircle, ArrowRight, Eye, EyeOff } from "lucide-react";

import { registerAccount, type SignInState } from "@/app/login/actions";
import { cx } from "@/lib/cx";

// Self sign-up, shown only when the server opens it (FLAGMESH_SELF_SIGNUP). Create a new company
// (you become its admin and connect your own Flagsmith) or join one created that way with a role
// from the server; admin is never offered there. The demo is never listed: it is read-only.

const INPUT = "h-10 w-full rounded-xl border border-border-strong bg-surface px-3.5 text-sm text-fg shadow-1 outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-subtle focus:border-accent focus:shadow-[0_0_0_4px_var(--accent-soft)]";

const ROLE_TEXT: Record<string, { label: string; line: string }> = {
  engineer: { label: "Engineer", line: "Builds the safety net: features, services, backups. Proposes, never approves." },
  commander: { label: "Incident commander", line: "Runs incidents and approves backups, in the app or in Slack." },
  leadership: { label: "Leadership", line: "Business view: outage cost, readiness, budgets and requests." },
};

export type Company = { slug: string; name: string };

export function SignUpForm({ roles, companies }: { roles: string[]; companies: Company[] }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(registerAccount, { error: null });
  const [role, setRole] = useState(roles[0] ?? "engineer");
  const [company, setCompany] = useState<"new" | "join">(companies.length ? "join" : "new");
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor="su-name" className="block text-[13px] font-medium">Your name</label>
        <input id="su-name" name="name" autoComplete="name" placeholder="Sam Rivera" required maxLength={80} className={INPUT} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="su-email" className="block text-[13px] font-medium">Work email</label>
        <input id="su-email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required className={INPUT} />
        <p className="text-xs text-subtle">Use the email you use in Slack, so you can approve and get alerts there.</p>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 block text-[13px] font-medium">Company</legend>
        <input type="hidden" name="company" value={company} />
        <div role="radiogroup" aria-label="Company" className="grid grid-cols-2 gap-2">
          {([["new", "Create a new company"], ["join", "Join an existing one"]] as const).map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={company === v} disabled={v === "join" && !companies.length}
              onClick={() => setCompany(v)}
              className={cx("h-10 rounded-xl border px-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                company === v ? "border-accent bg-accent-soft text-accent" : "border-border-strong bg-surface hover:bg-surface-2")}>
              {label}
            </button>
          ))}
        </div>
        {company === "new" ? (
          <>
            <label htmlFor="su-company" className="sr-only">Company name</label>
            <input id="su-company" name="company_name" placeholder="Company name, e.g. Northwind" required minLength={2} maxLength={120} className={INPUT} />
            <p className="text-xs text-muted">You become its admin: connect your own Flagsmith, then invite your team or let them join here.</p>
          </>
        ) : (
          <>
            <label htmlFor="su-workspace" className="sr-only">Company to join</label>
            <select id="su-workspace" name="workspace" required className={cx(INPUT, "appearance-auto")} defaultValue={companies[0]?.slug}>
              {companies.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </>
        )}
      </fieldset>
      {company === "join" && (
        <div className="space-y-1.5">
          <label htmlFor="su-role" className="block text-[13px] font-medium">Your role</label>
          <select id="su-role" name="role" value={role} onChange={(e) => setRole(e.target.value)} className={cx(INPUT, "appearance-auto")}>
            {roles.map((r) => <option key={r} value={r}>{ROLE_TEXT[r]?.label ?? r}</option>)}
          </select>
          <p className="text-xs text-muted">{ROLE_TEXT[role]?.line}</p>
        </div>
      )}
      <div className="space-y-1.5">
        <label htmlFor="su-password" className="block text-[13px] font-medium">Password</label>
        <div className="relative">
          <input id="su-password" name="password" type={show ? "text" : "password"} autoComplete="new-password" minLength={12} required className={cx(INPUT, "pr-11")} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
            className="absolute inset-y-0 right-1 my-auto inline-flex size-9 items-center justify-center rounded-lg text-subtle transition-colors hover:text-fg">
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <p className="text-xs text-subtle">At least 12 characters.</p>
      </div>
      {state.error && (
        <p key={state.error} role="alert" className="fm-shake flex items-start gap-2 rounded-xl border border-unavailable/25 bg-unavailable-soft px-3 py-2.5 text-sm text-unavailable">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />{state.error}
        </p>
      )}
      <button type="submit" disabled={pending}
        className="fm-chunky group inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[0.95rem] font-semibold text-accent-fg hover:bg-accent-hover disabled:cursor-wait disabled:opacity-80">
        {pending ? "Creating your account…" : <>Create account <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden /></>}
      </button>
    </form>
  );
}
