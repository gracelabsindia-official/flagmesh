import type { Metadata } from "next";

import { EvidencePage } from "@/features/evidence/EvidencePage";

export const metadata: Metadata = { title: "Health signals" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <EvidencePage ws={ws} />;
}
