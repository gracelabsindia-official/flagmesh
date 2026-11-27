import { redirect } from "next/navigation";

import { readSession } from "@/lib/session";

export default async function Root() {
  const { token, workspace } = await readSession();
  redirect(token && workspace ? `/w/${workspace}/overview` : "/login");
}
