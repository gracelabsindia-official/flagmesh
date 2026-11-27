import type { Metadata } from "next";

import { ReportDetail } from "@/features/reports/ReportDetail";

export const metadata: Metadata = { title: "Report" };

export default async function Page({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  return <ReportDetail ws={ws} id={id} />;
}
