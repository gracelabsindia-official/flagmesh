import "server-only";

import { cookies } from "next/headers";

// The FlagMesh session token lives only in an httpOnly cookie and is attached server-side by the
// /api/fm proxy. Browser JavaScript never reads it.
export const TOKEN_COOKIE = "fm_token";
export const WORKSPACE_COOKIE = "fm_ws";
export const SSO_STATE_COOKIE = "fm_sso_state";

export function apiBaseUrl(): string {
  return process.env.FLAGMESH_API_URL ?? "http://127.0.0.1:8080";
}

export function secureCookies(): boolean {
  return process.env.NODE_ENV === "production" && process.env.FLAGMESH_INSECURE_COOKIES !== "1";
}

export async function readSession(): Promise<{ token: string | null; workspace: string | null }> {
  const jar = await cookies();
  return {
    token: jar.get(TOKEN_COOKIE)?.value ?? null,
    workspace: jar.get(WORKSPACE_COOKIE)?.value ?? null,
  };
}

export interface WorkspaceRef { slug: string; name: string; role: string }
export interface SessionPayload { token: string; expires_at: string; workspaces: WorkspaceRef[] }

/** Server-to-server call to the FlagMesh API. Never throws: network failures become status 0. */
export async function callApi(path: string, init: RequestInit & { token?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  try {
    const res = await fetch(`${apiBaseUrl()}/api/v1${path}`, {
      ...init, headers, cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, body };
  } catch {
    return { status: 0, body: null };
  }
}

export function apiErrorMessage(status: number, body: unknown, fallback: string): string {
  if (status === 0) return "The FlagMesh API is unreachable. Check that the backend is running.";
  const msg = (body as { error?: { message?: string } } | null)?.error?.message;
  return msg ?? `${fallback} (HTTP ${status}).`;
}

/** Stores the session and returns where to go next: the only workspace, or the picker. */
export async function startSession(s: SessionPayload): Promise<string> {
  const jar = await cookies();
  const maxAge = Math.max(60, Math.floor((Date.parse(s.expires_at) - Date.now()) / 1000));
  const base = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: secureCookies(), maxAge };
  jar.set(TOKEN_COOKIE, s.token, base);
  const only = s.workspaces.length === 1 ? s.workspaces[0] : undefined;
  if (only) {
    jar.set(WORKSPACE_COOKIE, only.slug, base);
    return `/w/${only.slug}/overview`;
  }
  jar.delete(WORKSPACE_COOKIE);
  return "/login/workspace";
}
