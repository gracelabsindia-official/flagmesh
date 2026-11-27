import type { Metadata } from "next";

import { GraphPage } from "@/features/graph/GraphPage";

export const metadata: Metadata = { title: "Dependency map" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <GraphPage ws={ws} />;
}
