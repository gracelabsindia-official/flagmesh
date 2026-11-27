"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Clock, X } from "lucide-react";

export interface ProviderInfo { id: string; name: string; configured: boolean }

export const ICONS: Record<string, ReactNode> = {
  microsoft: (
    <svg aria-hidden="true" viewBox="0 0 21 21" className="size-[18px]">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  ),
  google: (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px]">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
    </svg>
  ),
  oidc: (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] text-muted" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="4" y="10" width="16" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  ),
};

const PRODUCT: Record<string, string> = {
  microsoft: "Microsoft Entra ID", google: "Google Workspace", oidc: "your organisation's single sign-on",
};

function label(p: ProviderInfo) {
  if (p.id === "oidc") return p.name === "Single sign-on" ? "Continue with SSO" : `Continue with ${p.name}`;
  return `Continue with ${p.name}`;
}

const BUTTON = "fm-chunky group flex h-11 w-full items-center justify-center gap-3 rounded-xl bg-surface text-[0.95rem] font-medium text-fg hover:bg-surface-2 focus-visible:outline-offset-2";

function NotSetUp({ provider, onClose }: { provider: ProviderInfo | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (provider && !d.open) d.showModal();
    if (!provider && d.open) d.close();
  }, [provider]);

  const product = provider ? PRODUCT[provider.id] ?? provider.name : "";

  function useEmail() {
    onClose();
    setTimeout(() => document.getElementById("email")?.focus(), 50);
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="sso-title" aria-describedby="sso-desc"
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="fm-dialog m-auto w-[calc(100%-2rem)] max-w-[400px] rounded-2xl border border-border bg-surface p-0 text-fg shadow-2">
      {provider && (
        <div className="p-6 text-center">
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 rounded-lg p-1.5 text-subtle transition-colors hover:bg-surface-2 hover:text-fg">
            <X size={16} />
          </button>
          <span className="relative mx-auto inline-flex size-14 items-center justify-center rounded-2xl border border-border bg-surface shadow-1">
            {ICONS[provider.id]}
            <span className="absolute -bottom-1.5 -right-1.5 inline-flex size-6 items-center justify-center rounded-full border-2 border-surface bg-degraded-soft text-degraded">
              <Clock size={12} aria-hidden />
            </span>
          </span>
          <h2 id="sso-title" className="mt-4 text-lg font-semibold">{provider.name} sign-in isn&apos;t available yet</h2>
          <p id="sso-desc" className="mt-2 text-sm text-muted">
            Your organisation hasn&apos;t connected {product} to FlagMesh. Ask your IT administrator to turn it on.
            Until then, sign in with your work email.
          </p>
          <div className="mt-6 grid gap-2">
            <button type="button" onClick={useEmail}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-3 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover">
              Sign in with email
            </button>
            <button type="button" onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-xl px-3 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg">
              Close
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** Provider buttons. Configured ones start OIDC; others explain, gracefully, who can enable them. */
export function SsoButtons({ providers }: { providers: ProviderInfo[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [notSetUp, setNotSetUp] = useState<ProviderInfo | null>(null);

  return (
    <>
      <ul className="space-y-2">
        {providers.map((p) => (
          <li key={p.id}>
            {p.configured ? (
              <a href={`/auth/sso/${p.id}`} onClick={() => setPending(p.id)} aria-busy={pending === p.id} className={BUTTON}>
                {pending === p.id ? <span className="fm-spin size-4 rounded-full border-2 border-border-strong border-t-accent" aria-hidden /> : ICONS[p.id]}
                {pending === p.id ? `Redirecting to ${p.name}…` : label(p)}
              </a>
            ) : (
              <button type="button" onClick={() => setNotSetUp(p)} className={BUTTON} aria-haspopup="dialog">
                {ICONS[p.id]}{label(p)}
              </button>
            )}
          </li>
        ))}
      </ul>
      <NotSetUp provider={notSetUp} onClose={() => setNotSetUp(null)} />
    </>
  );
}
