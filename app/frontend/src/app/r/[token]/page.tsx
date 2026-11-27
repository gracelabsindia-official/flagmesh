import type { Metadata } from "next";

import { PrintButton } from "@/features/reports/PrintButton";
import { ReportView } from "@/features/reports/ReportView";
import { apiBaseUrl } from "@/lib/session";
import type { ReportSnapshot } from "@/types/api";

export const metadata: Metadata = { title: "Report", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// A report someone shared. No sign-in: the unguessable, expiring token is the permission, and
// only the frozen snapshot is returned. The server fetches it; no session or key is involved.
export default async function SharedReport({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let report: ReportSnapshot | null = null;
  if (/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    try {
      const res = await fetch(`${apiBaseUrl()}/api/v1/public/reports/${token}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (res.ok) report = (await res.json()) as ReportSnapshot;
    } catch { /* shown as unavailable below */ }
  }
  return (
    <main className="min-h-screen bg-bg px-4 py-8 print:bg-white print:p-0">
      {report ? (
        <>
          <div className="mx-auto mb-4 flex max-w-4xl justify-end print:hidden"><PrintButton /></div>
          <ReportView r={report} />
        </>
      ) : (
        <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface p-6 text-center shadow-1">
          <h1 className="text-lg font-semibold">This report is not available</h1>
          <p className="mt-2 text-sm text-muted">The link has expired or was turned off. Ask the person who shared it for a new one.</p>
        </div>
      )}
    </main>
  );
}
