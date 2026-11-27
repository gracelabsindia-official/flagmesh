import type { Metadata } from "next";

import { WhatIfPage } from "@/features/blast-radius/WhatIfPage";

export const metadata: Metadata = { title: "What if" };

export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <WhatIfPage ws={ws} />;
}
