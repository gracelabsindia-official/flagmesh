"use client";

import { Lock } from "lucide-react";
import type { ReactNode } from "react";

import { useApi } from "@/hooks/useApi";
import { api } from "@/services/api";
import type { Member } from "@/types/api";

import { joinWords, rolesWith, type Perm } from "./roles";

// One directory request per workspace a minute, however many components ask for names.
const cache = new Map<string, { at: number; p: Promise<Member[]> }>();
const TTL_MS = 60_000;

function loadPeople(ws: string): Promise<Member[]> {
  const hit = cache.get(ws);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  const p = api.members(ws);
  p.catch(() => cache.delete(ws));
  cache.set(ws, { at: Date.now(), p });
  return p;
}

/** Call after adding, changing or removing someone so every view reloads the directory. */
export function forgetPeople(ws: string) { cache.delete(ws); }

export function usePeople(ws: string) {
  return useApi(() => loadPeople(ws), [ws]);
}

/** A name for a user id, falling back to a short id for people no longer in the workspace. */
export function nameOf(people: Member[] | null, id: string, meId?: string): string {
  if (id === meId) return "you";
  return people?.find((p) => p.id === id)?.display_name ?? `former member ${id.slice(0, 6)}`;
}

/** "Incident commanders and admins approve backups: Alex and Sam." Names come from the live directory. */
export function WhoCan({ ws, perm, does }: { ws: string; perm: Perm; does: string }) {
  const people = usePeople(ws);
  const roles = rolesWith(perm);
  const names = (people.data ?? []).filter((p) => roles.some((r) => r.id === p.role) && !p.you).map((p) => p.display_name);
  const who = joinWords(roles.map((r) => r.plural.toLowerCase()));
  return (
    <>
      {who.charAt(0).toUpperCase() + who.slice(1)} {does}
      {names.length > 0 && <>: {names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : joinWords(names)}</>}.
    </>
  );
}

/** Calm stand-in for a section this role does not use. Never red, never a raw permission name. */
export function NotInYourRole({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-surface p-5 text-sm shadow-1">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted"><Lock size={16} aria-hidden /></span>
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 text-muted">{children}</p>
      </div>
    </div>
  );
}
