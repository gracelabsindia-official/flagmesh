import type { Metadata } from "next";

import { FlagChangesPage } from "@/features/registry/FlagChangesPage";

export const metadata: Metadata = { title: "Recent flag changes" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <FlagChangesPage ws={ws} />;
}
