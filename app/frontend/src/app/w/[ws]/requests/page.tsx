import type { Metadata } from "next";

import { RequestsPage } from "@/features/requests/RequestsPage";

export const metadata: Metadata = { title: "Requests" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <RequestsPage ws={ws} />;
}
