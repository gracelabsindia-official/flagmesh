import { NextRequest, NextResponse } from "next/server";

import { apiBaseUrl } from "@/lib/session";

// Public endpoint for Slack button clicks. Forwards the raw body and Slack's signature headers
// unchanged; the API verifies the signature, so nothing here is trusted.
export async function POST(req: NextRequest, ctx: { params: Promise<{ ws: string }> }) {
  const { ws } = await ctx.params;
  if (!/^[a-z0-9-]{1,64}$/.test(ws)) return NextResponse.json({ error: "bad workspace" }, { status: 404 });
  const headers: Record<string, string> = { "Content-Type": req.headers.get("content-type") ?? "application/x-www-form-urlencoded" };
  for (const h of ["x-slack-signature", "x-slack-request-timestamp"]) {
    const v = req.headers.get(h);
    if (v) headers[h] = v;
  }
  try {
    const upstream = await fetch(`${apiBaseUrl()}/api/v1/integrations/slack/${ws}/interactions`, {
      method: "POST", headers, body: await req.text(), cache: "no-store", signal: AbortSignal.timeout(2800),
    });
    return new NextResponse(await upstream.text(), { status: upstream.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return NextResponse.json({ error: "FlagMesh API is unreachable" }, { status: 503 });
  }
}
