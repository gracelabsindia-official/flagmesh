"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { logoForResource } from "@/lib/logos";
import { api, ApiError } from "@/services/api";
import type { Resource } from "@/types/api";

// Declare what a feature leans on, one click per service. This is how FlagMesh knows what breaks
// when a service fails; each link is a declared dependency, logged like every registry change.

export function AddDependency({ ws, featureKey, services, linked, onAdded }: {
  ws: string; featureKey: string; services: Resource[]; linked: string[]; onAdded: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = services.filter((s) => !linked.includes(s.id));
  if (!left.length) return null;
  async function add(key: string) {
    setBusy(key); setError(null);
    try { await api.addDependency(ws, featureKey, key); onAdded(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not add that."); }
    finally { setBusy(null); }
  }
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-subtle">It depends on…</h3>
      <div className="flex flex-wrap gap-1.5">
        {left.map((s) => (
          <button key={s.id} type="button" disabled={busy !== null} onClick={() => add(s.key)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface py-1 pl-1 pr-2.5 text-sm transition-colors hover:border-accent hover:bg-accent-soft disabled:opacity-60">
            <BrandTile size="xs" logo={logoForResource(s.key, s.name)} name={s.name} />
            {s.name}<Plus size={13} className="text-subtle" aria-hidden />
            <span className="sr-only">Add as a dependency</span>
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-unavailable">{error}</p>}
    </section>
  );
}
