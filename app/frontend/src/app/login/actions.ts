"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  apiErrorMessage, callApi, secureCookies, startSession, TOKEN_COOKIE, WORKSPACE_COOKIE,
  type SessionPayload,
} from "@/lib/session";

export interface SignInState { error: string | null }

/** Email and password, verified by the API (scrypt, lockout after repeated failures). */
export async function passwordSignIn(_: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  const { status, body } = await callApi("/auth/login", {
    method: "POST", body: JSON.stringify({ email, password }),
  });
  if (status !== 200) return { error: apiErrorMessage(status, body, "Sign-in failed") };
  const s = body as SessionPayload;
  if (s.workspaces.length === 0) return { error: "Your account is not a member of any workspace yet." };
  redirect(await startSession(s));
}

/** API token sign-in: for automation accounts and break-glass access that must not depend on an IdP. */
export async function tokenSignIn(_: SignInState, form: FormData): Promise<SignInState> {
  const workspace = String(form.get("workspace") ?? "").trim().toLowerCase();
  const token = String(form.get("token") ?? "").trim();
  if (!/^[a-z0-9-]{1,64}$/.test(workspace) || !token) {
    return { error: "Enter a workspace slug and an API token." };
  }
  const { status, body } = await callApi(`/workspaces/${workspace}/me`, { token });
  if (status === 401) return { error: "That token is invalid, expired or revoked." };
  if (status === 404) return { error: "No access to that workspace with this token." };
  if (status !== 200) return { error: apiErrorMessage(status, body, "Sign-in failed") };
  const jar = await cookies();
  const base = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: secureCookies(), maxAge: 60 * 60 * 12 };
  jar.set(TOKEN_COOKIE, token, base);
  jar.set(WORKSPACE_COOKIE, workspace, base);
  redirect(`/w/${workspace}/overview`);
}

/** Revokes the server-side session (API tokens are left alone) and clears cookies. */
export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(TOKEN_COOKIE)?.value;
  if (token) await callApi("/auth/logout", { method: "POST", token });
  jar.delete(TOKEN_COOKIE);
  jar.delete(WORKSPACE_COOKIE);
  redirect("/login");
}

/** Self sign-up: a new company (you become its admin) or a role in a company made that way. */
export async function registerAccount(_: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get("email") ?? "").trim();
  const display_name = String(form.get("name") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const company = form.get("company") === "new" ? "new" : "join";
  const company_name = String(form.get("company_name") ?? "").trim();
  const workspace = String(form.get("workspace") ?? "");
  const role = String(form.get("role") ?? "engineer");
  if (!email || !display_name || !password) return { error: "Enter your name, email and a password." };
  if (password.length < 12) return { error: "Use at least 12 characters for the password." };
  if (company === "new" && company_name.length < 2) return { error: "Give your company a name." };
  if (company === "join" && !workspace) return { error: "Pick the company to join." };
  if (company === "join" && !["engineer", "commander", "leadership"].includes(role)) return { error: "Pick your role." };
  const { status, body } = await callApi("/auth/register", {
    method: "POST", body: JSON.stringify({ email, display_name, password, role, company, company_name, workspace }),
  });
  if (status !== 201) return { error: apiErrorMessage(status, body, "Could not create the account") };
  const target = await startSession(body as SessionPayload);
  redirect(`${target}${target.includes("?") ? "&" : "?"}welcome=1`);
}
