import type { Metadata } from "next";

import { OverviewPage } from "@/features/overview/OverviewPage";

export const metadata: Metadata = { title: "Home" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <OverviewPage ws={ws} />;
}
