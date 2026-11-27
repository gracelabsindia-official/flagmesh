import type { Metadata } from "next";

import { AccessPage } from "@/features/governance/AccessPage";

export const metadata: Metadata = { title: "Team & access" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <AccessPage ws={ws} />;
}
