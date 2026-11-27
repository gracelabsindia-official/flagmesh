import { redirect } from "next/navigation";

// Integrations moved into Settings → Connections.
export default async function Page({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  redirect(`/w/${ws}/connections`);
}
