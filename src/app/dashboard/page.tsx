import { redirect } from "next/navigation";
import { getNhostServerClient } from "@/lib/nhost/server";
import { DashboardClient } from "./DashboardClient";

export default async function DashboardPage() {
  const nhost = await getNhostServerClient();
  const session = nhost.getUserSession();
  if (!session) {
    redirect("/signin");
  }

  return (
    <DashboardClient
      initialEmail={session.user?.email ?? ""}
      initialId={session.user?.id ?? ""}
    />
  );
}
