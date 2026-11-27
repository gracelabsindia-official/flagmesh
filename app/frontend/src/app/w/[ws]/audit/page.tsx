import type { Metadata } from "next";

import { AuditPage } from "@/features/audit/AuditPage";

export const metadata: Metadata = { title: "Activity log" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <AuditPage ws={ws} />;
}
