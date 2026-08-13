import { redirect } from "next/navigation";
import { getNhostServerClient } from "@/lib/nhost/server";
import { WorkflowEditor } from "./WorkflowEditor";

export default async function WorkflowPage({
  params,
}: {
  params: Promise<{ workflowId: string }>;
}) {
  const { workflowId } = await params;
  const nhost = await getNhostServerClient();
  if (!nhost.getUserSession()) {
    redirect("/signin");
  }

  return <WorkflowEditor workflowId={workflowId} />;
}
