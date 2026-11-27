import type { Metadata } from "next";

import { PlaybooksPage } from "@/features/playbooks/PlaybooksPage";

export const metadata: Metadata = { title: "Backups by service" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <PlaybooksPage ws={ws} />;
}
