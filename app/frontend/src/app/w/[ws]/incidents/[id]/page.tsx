import type { Metadata } from "next";

import { IncidentWorkspace } from "@/features/incidents/IncidentWorkspace";

export const metadata: Metadata = { title: "Incident" };

export default async function Page({ params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  return <IncidentWorkspace ws={ws} id={id} />;
}
