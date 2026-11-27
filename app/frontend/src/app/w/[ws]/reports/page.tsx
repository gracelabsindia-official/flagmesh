import type { Metadata } from "next";

import { ReportsPage } from "@/features/reports/ReportsPage";

export const metadata: Metadata = { title: "Reports & alerts" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <ReportsPage ws={ws} />;
}
