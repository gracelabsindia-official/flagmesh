import { NextResponse, type NextRequest } from "next/server";

import { readSession, secureCookies, WORKSPACE_COOKIE } from "@/lib/session";

/** Remembers the chosen workspace. Membership is still enforced by the API on every request. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const { token } = await readSession();
  if (!token || !/^[a-z0-9-]{1,64}$/.test(slug)) return NextResponse.redirect(new URL("/login", req.url));
  const res = NextResponse.redirect(new URL(`/w/${slug}/overview`, req.url));
  res.cookies.set(WORKSPACE_COOKIE, slug, {
    httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: 60 * 60 * 12,
  });
  return res;
}
