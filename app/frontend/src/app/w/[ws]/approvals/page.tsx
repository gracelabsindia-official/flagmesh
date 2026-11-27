import type { Metadata } from "next";

import { ApprovalsPage } from "@/features/approvals/ApprovalsPage";

export const metadata: Metadata = { title: "Approvals" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <ApprovalsPage ws={ws} />;
}
