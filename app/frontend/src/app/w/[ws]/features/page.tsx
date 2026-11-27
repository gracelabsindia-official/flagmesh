import type { Metadata } from "next";

import { FeaturesPage } from "@/features/registry/FeaturesPage";

export const metadata: Metadata = { title: "Features" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <FeaturesPage ws={ws} />;
}
