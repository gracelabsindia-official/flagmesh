import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";

import { Logo } from "@/components/layout/Logo";
import { DemoCredentials, type DemoAccount } from "@/features/auth/DemoCredentials";
import { LoginIllustration } from "@/features/auth/LoginIllustration";
import { PasswordForm, TokenSection } from "@/features/auth/SignInForm";
import { type Company, SignUpForm } from "@/features/auth/SignUpForm";
import { SsoButtons, type ProviderInfo } from "@/features/auth/SsoButtons";
import { callApi } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

const rise = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; mode?: string }> }) {
  const { error, mode } = await searchParams;
  const { status, body } = await callApi("/auth/providers");
  const info = status === 200 ? (body as { password: boolean; providers: ProviderInfo[]; demo?: DemoAccount[]; signup_roles?: string[] }) : null;
  const roles = info?.signup_roles ?? [];
  const signup = mode === "signup" && roles.length > 0;
  const companies = signup ? await callApi("/auth/companies").then((r) => (r.status === 200 ? (r.body as Company[]) : [])) : [];

  return (
    <main id="main" className="fm-login-bg flex min-h-screen items-center justify-center p-3 sm:p-4">
      {/* One card: the pixel landscape runs along its bottom, the sign-in form is a subcard on top. */}
      <div className="fm-band fm-rise relative w-full max-w-[1280px] overflow-hidden rounded-[28px] border-[1.5px] border-ink shadow-[0_6px_0_var(--ink)] lg:min-h-[min(760px,calc(100vh-32px))]" style={rise(0)}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0"><LoginIllustration /></div>

        <div className="relative grid gap-10 p-4 pb-[24vw] sm:p-7 sm:pb-[24vw] lg:grid-cols-[400px_minmax(0,1fr)] lg:gap-14 lg:p-7">
          <section>
            <div className="mb-4 lg:hidden"><Logo wordmark size={26} /></div>
          <div className="fm-login-card fm-rise w-full rounded-[20px] border-[1.5px] border-ink bg-surface p-6 shadow-[0_6px_0_var(--ink)] sm:p-7" style={rise(60)}>
            <h1 className="font-serif text-[2.1rem] font-normal leading-[1.05] tracking-[-0.02em] text-ink">{signup ? "Create your account" : "Welcome back"}</h1>
            <p className="mt-1.5 text-sm text-muted">{signup ? "Pick your role and try every step yourself: map, break, back up, approve, recover." : "Sign in to keep your app running when a service it relies on breaks."}</p>
            {info && !signup && <DemoCredentials accounts={info.demo ?? []} providers={info.providers} />}

            {error && (
              <p role="alert" className="fm-shake mt-6 flex items-start gap-2 rounded-xl border border-unavailable/25 bg-unavailable-soft px-3 py-2.5 text-sm text-unavailable">
                <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />{error}
              </p>
            )}

            {signup ? (
              <div className="mt-5 space-y-4">
                <SignUpForm roles={roles} companies={companies} />
                <p className="text-center text-sm text-muted">Have an account? <Link href="/login" className="font-medium text-accent hover:underline">Sign in</Link></p>
              </div>
            ) : info === null ? (
              <div role="alert" className="mt-8 rounded-xl border border-degraded/30 bg-degraded-soft p-4 text-sm">
                <p className="font-medium">FlagMesh is starting up</p>
                <p className="mt-1 text-muted">Sign-in options will appear in a moment. Refresh the page shortly.</p>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <SsoButtons providers={info.providers} />
                {info.password && (
                  <>
                    <div className="flex items-center gap-3 text-xs text-subtle">
                      <span className="h-px flex-1 bg-border-strong" />or use your email<span className="h-px flex-1 bg-border-strong" />
                    </div>
                    <PasswordForm />
                  </>
                )}
                {roles.length > 0 && (
                  <p className="text-center text-sm text-muted">New here? <Link href="/login?mode=signup" className="font-medium text-accent hover:underline">Create an account</Link> and pick your role.</p>
                )}
              </div>
            )}

            {!signup && <div className="mt-4"><TokenSection /></div>}
          </div>
          </section>

          {/* Message, top right of the card. Decorative only. */}
          <div className="hidden pt-2 lg:block">
            <Logo wordmark size={26} />
            <h2 className="fm-rise mt-14 max-w-[540px] font-serif text-[2.6rem] font-normal leading-[1.05] tracking-[-0.02em] text-ink" style={rise(120)}>
              Vendors have bad days. Your app doesn&apos;t have to.
            </h2>
            <p className="fm-rise mt-4 max-w-[440px] text-lg text-ink/75" style={rise(200)}>
              When a service breaks, FlagMesh moves your features to their backup.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
