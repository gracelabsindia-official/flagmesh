import type { Metadata } from "next";

import { ReliabilityPage } from "@/features/insights/ReliabilityPage";

export const metadata: Metadata = { title: "Reliability" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <ReliabilityPage ws={ws} />;
}
