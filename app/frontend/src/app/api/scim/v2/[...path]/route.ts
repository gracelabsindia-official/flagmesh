import { NextRequest, NextResponse } from "next/server";

import { apiBaseUrl } from "@/lib/session";

// Public SCIM 2.0 endpoint for Microsoft Entra ID, Okta and other identity providers:
// {public_url}/api/scim/v2. The provider's own bearer token (from Team & access, Directory) is
// passed through unchanged; no FlagMesh session is involved.
async function forward(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (path.some((p) => p === ".." || p.includes("/"))) {
    return NextResponse.json({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: "400", detail: "Invalid path" }, { status: 400 });
  }
  const headers: Record<string, string> = { "Content-Type": req.headers.get("content-type") ?? "application/scim+json" };
  const auth = req.headers.get("authorization");
  if (auth) headers.Authorization = auth;
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBaseUrl()}/api/v1/scim/v2/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`, {
      method: req.method, headers, cache: "no-store", signal: AbortSignal.timeout(30000),
      body: ["GET", "HEAD", "DELETE"].includes(req.method) ? undefined : await req.text(),
    });
  } catch {
    return NextResponse.json({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: "503", detail: "FlagMesh API is unreachable" }, { status: 503 });
  }
  const empty = [204, 205, 304].includes(upstream.status);
  return new NextResponse(empty ? null : await upstream.text(), {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/scim+json", "Cache-Control": "no-store" },
  });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
