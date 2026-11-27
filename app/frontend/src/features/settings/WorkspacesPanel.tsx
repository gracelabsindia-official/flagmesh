"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badges";
import { BrandTile } from "@/components/ui/BrandTile";
import { Field, Input } from "@/components/ui/forms";
import { Drawer } from "@/components/ui/LineTabs";
import { Button } from "@/components/ui/primitives";
import { AsyncBlock } from "@/components/ui/states";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api, ApiError, type WorkspaceSummary } from "@/services/api";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);

function AddWorkspace({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finalSlug = slug || slugify(name);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const w = await api.createWorkspace({ name: name.trim(), slug: finalSlug });
      router.push(`/w/${w.slug}/settings`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add the workspace.");
    } finally { setBusy(false); }
  };
  return (
    <Drawer open={open} onClose={onClose} title="Add a workspace" subtitle="One workspace per Flagsmith organisation or team."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={create} disabled={busy || name.trim().length < 2 || finalSlug.length < 2}>{busy ? "Adding…" : "Add workspace"}</Button></>}>
      <div className="space-y-4">
        <Field label="Name" htmlFor="ws-name"><Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Payments team" /></Field>
        <Field label="Short name for links" htmlFor="ws-slug" hint={`Address: /w/${finalSlug || "…"}`}>
          <Input id="ws-slug" value={slug} onChange={(e) => setSlug(slugify(e.target.value))} placeholder={slugify(name) || "payments"} />
        </Field>
        <ol className="space-y-2 rounded-xl bg-surface-2 p-4 text-xs text-muted">
          <li><span className="font-semibold text-fg">1.</span> You become the owner of the new workspace.</li>
          <li><span className="font-semibold text-fg">2.</span> In its Settings, Connections, set its Flagsmith account: API URL and organisation API key.</li>
          <li><span className="font-semibold text-fg">3.</span> Its features, incidents and activity log are separate from this one.</li>
        </ol>
        {error && <p role="alert" className="text-sm text-unavailable">{error}</p>}
      </div>
    </Drawer>
  );
}

function WorkspaceCard({ w, current }: { w: WorkspaceSummary; current: boolean }) {
  return (
    <Link href={`/w/${w.slug}/overview`} aria-current={current ? "page" : undefined}
      className={cx("flex min-w-0 flex-col gap-3 rounded-2xl border bg-surface p-4 shadow-1 transition hover:-translate-y-0.5 hover:border-border-strong",
        current ? "border-accent shadow-[0_0_0_3px_var(--accent-soft)]" : "border-border")}>
      <span className="flex items-center gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-base font-bold uppercase text-accent-fg">{w.name.slice(0, 1)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{w.name}</span>
          <span className="block truncate font-mono text-xs text-subtle">{w.slug}</span>
        </span>
        {current && <Check size={16} className="text-accent" aria-label="Current workspace" />}
      </span>
      <span className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="neutral">{w.role.replace(/_/g, " ")}</Badge>
        <span className="inline-flex items-center gap-1.5 text-muted"><BrandTile size="sm" logo="flagsmith" className="size-5 rounded-md" />{w.flagsmith === "own account" ? "Own Flagsmith account" : "Server's Flagsmith account"}</span>
      </span>
    </Link>
  );
}

/** Every workspace you belong to, each with its own Flagsmith account; switch or add one. */
export function WorkspacesPanel({ ws, admin }: { ws: string; admin: boolean }) {
  const state = useApi(() => api.workspaces(), []);
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <p className="mb-4 max-w-3xl text-sm text-muted">
        Each workspace has its own features, incidents, approvals and activity log, and can point at its own Flagsmith organisation.
        Set a workspace&apos;s Flagsmith account in its Connections tab.
      </p>
      <AsyncBlock state={state}>
        {(list) => (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {list.map((w) => <WorkspaceCard key={w.slug} w={w} current={w.slug === ws} />)}
            {admin && (
              <button type="button" onClick={() => setAdding(true)}
                className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-strong text-sm font-medium text-muted transition hover:border-accent hover:text-accent">
                <Plus size={18} aria-hidden /> Add a workspace
              </button>
            )}
          </div>
        )}
      </AsyncBlock>
      <AddWorkspace open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
