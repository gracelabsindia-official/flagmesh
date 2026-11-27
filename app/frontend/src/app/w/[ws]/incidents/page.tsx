import type { Metadata } from "next";

import { IncidentsPage } from "@/features/incidents/IncidentsPage";

export const metadata: Metadata = { title: "Incidents" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <IncidentsPage ws={ws} />;
}
