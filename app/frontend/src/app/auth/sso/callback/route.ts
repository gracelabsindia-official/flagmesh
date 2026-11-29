import { NextResponse, type NextRequest } from "next/server";

import { sameHost } from "@/lib/requestUrl";
import {
  apiErrorMessage, callApi, SSO_STATE_COOKIE, startSession, type SessionPayload,
} from "@/lib/session";

function back(req: NextRequest, error: string) {
  const url = sameHost(req, "/login");
  url.searchParams.set("error", error);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: SSO_STATE_COOKIE, path: "/auth/sso" });
  return res;
}

/** Identity provider redirect target. The state must match the cookie set when sign-in started. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const idpError = q.get("error_description") ?? q.get("error");
  if (idpError) return back(req, `The identity provider declined sign-in: ${idpError.slice(0, 200)}`);
  const state = q.get("state") ?? "";
  const code = q.get("code") ?? "";
  if (!state || !code || req.cookies.get(SSO_STATE_COOKIE)?.value !== state) {
    return back(req, "This sign-in attempt could not be verified. Start again from this page.");
  }
  const { status, body } = await callApi("/auth/oidc/callback", {
    method: "POST", body: JSON.stringify({ state, code }),
  });
  if (status !== 200) return back(req, apiErrorMessage(status, body, "Single sign-on failed"));
  const s = body as SessionPayload;
  if (s.workspaces.length === 0) return back(req, "Your account is not a member of any workspace yet.");
  const res = NextResponse.redirect(sameHost(req, await startSession(s)));
  res.cookies.delete({ name: SSO_STATE_COOKIE, path: "/auth/sso" });
  return res;
}
