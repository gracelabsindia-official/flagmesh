import { NextRequest, NextResponse } from "next/server";

import { apiBaseUrl, TOKEN_COOKIE } from "@/lib/session";

// Same-origin proxy to the FlagMesh API. Adds the bearer token from the httpOnly cookie and
// forwards only the API path; it never contacts Flagsmith or any other system directly.
async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (path.some((p) => p === ".." || p.includes("/"))) {
    return NextResponse.json({ error: { code: "bad_path", message: "Invalid path" } }, { status: 400 });
  }
  const token = req.cookies.get(TOKEN_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Not signed in", details: null, correlation_id: null } },
      { status: 401 },
    );
  }
  const url = `${apiBaseUrl()}/api/v1/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  const contentType = req.headers.get("content-type");
  if (contentType) headers["Content-Type"] = contentType;
  const cid = req.headers.get("x-correlation-id");
  if (cid) headers["X-Correlation-ID"] = cid;

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: req.method,
      headers,
      body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.text(),
      cache: "no-store",
      // Assistant answers come from an external model and can take longer.
      signal: AbortSignal.timeout(path[2] === "assistant" ? 90000 : 15000),
    });
  } catch {
    return NextResponse.json(
      { error: { code: "api_unreachable", message: "FlagMesh API is unreachable", details: null, correlation_id: null } },
      { status: 503 },
    );
  }
  // 204/205/304 must not carry a body, not even an empty string, or the response throws.
  const empty = [204, 205, 304].includes(upstream.status);
  const body = empty ? null : await upstream.text();
  return new NextResponse(body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/json",
      "X-Correlation-ID": upstream.headers.get("x-correlation-id") ?? "",
      "Cache-Control": "no-store",
    },
  });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
