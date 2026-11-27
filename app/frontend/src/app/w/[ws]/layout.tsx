import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { readSession } from "@/lib/session";

export default async function WorkspaceLayout({ children, params }: {
  children: ReactNode; params: Promise<{ ws: string }>;
}) {
  const { ws } = await params;
  const { token } = await readSession();
  if (!token) redirect("/login");
  return <AppShell ws={ws}>{children}</AppShell>;
}
