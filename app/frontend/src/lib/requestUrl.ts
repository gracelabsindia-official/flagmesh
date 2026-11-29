import type { NextRequest } from "next/server";

/**
 * An absolute URL on the host the browser used. Inside the container Next.js listens on
 * 0.0.0.0, so `new URL(path, req.url)` would send people to http://0.0.0.0:3000/…; the Host
 * (or X-Forwarded-Host behind a proxy) header is what the browser actually typed.
 */
export function sameHost(req: NextRequest, path: string): URL {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return new URL(path, host ? `${proto}://${host}` : req.url);
}
