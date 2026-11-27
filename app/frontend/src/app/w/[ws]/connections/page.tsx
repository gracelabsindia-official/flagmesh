import type { Metadata } from "next";

import { SettingsPage } from "@/features/settings/SettingsPage";

export const metadata: Metadata = { title: "Connections" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <SettingsPage ws={ws} initialTab="connections" />;
}
