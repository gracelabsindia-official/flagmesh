import type { Metadata } from "next";

import { ServicesPage } from "@/features/registry/ServicesPage";

export const metadata: Metadata = { title: "Services" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <ServicesPage ws={ws} />;
}
