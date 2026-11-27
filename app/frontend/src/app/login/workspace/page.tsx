import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Logo } from "@/components/layout/Logo";
import { callApi, readSession, type WorkspaceRef } from "@/lib/session";
import { humanize } from "@/lib/format";

export const metadata: Metadata = { title: "Choose a workspace" };

export default async function ChooseWorkspace() {
  const { token } = await readSession();
  if (!token) redirect("/login");
  const { status, body } = await callApi("/auth/me", { token });
  if (status === 401) redirect("/login");
  const workspaces = (body as { workspaces?: WorkspaceRef[] } | null)?.workspaces ?? [];
  return (
    <main id="main" className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-2"><Logo wordmark /></div>
        <div className="rounded-xl border border-border bg-surface p-6 shadow-1">
          <h1 className="text-lg font-semibold">Choose a workspace</h1>
          {status !== 200 ? (
            <p role="alert" className="mt-2 text-sm text-unavailable">Could not load your workspaces (HTTP {status || "unreachable"}).</p>
          ) : (
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
              {workspaces.map((w) => (
                <li key={w.slug}>
                  <Link href={`/auth/workspace/${w.slug}`} prefetch={false}
                    className="flex items-center justify-between px-4 py-3 hover:bg-surface-2">
                    <span><span className="font-medium">{w.name}</span> <span className="font-mono text-xs text-subtle">{w.slug}</span></span>
                    <span className="text-xs text-muted">{humanize(w.role)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </main>
  );
}
