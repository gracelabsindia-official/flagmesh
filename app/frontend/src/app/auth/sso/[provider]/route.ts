import { NextResponse, type NextRequest } from "next/server";

import { sameHost } from "@/lib/requestUrl";
import { apiErrorMessage, callApi, secureCookies, SSO_STATE_COOKIE } from "@/lib/session";

/** Starts OIDC sign-in: the API creates state, nonce and PKCE; we bind the state to this browser. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!/^[a-z]{2,20}$/.test(provider)) return NextResponse.redirect(sameHost(req, "/login"));
  const { status, body } = await callApi(`/auth/oidc/${provider}/authorize`, { method: "POST" });
  if (status !== 200) {
    const url = sameHost(req, "/login");
    url.searchParams.set("error", apiErrorMessage(status, body, "Single sign-on is unavailable"));
    return NextResponse.redirect(url);
  }
  const { authorization_url, state } = body as { authorization_url: string; state: string };
  const res = NextResponse.redirect(authorization_url);
  // sameSite=lax so the cookie survives the top-level redirect back from the identity provider.
  res.cookies.set(SSO_STATE_COOKIE, state, {
    httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/auth/sso", maxAge: 600,
  });
  return res;
}
