import { NextResponse } from "next/server";
import { hasAdminAccess, hasuraAdminRequest } from "@/lib/hasura/admin";
import { runWorkflowByWebhook } from "@/lib/engine/executor";
import { HttpError } from "@/lib/engine/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

interface WebhookTrigger {
  id: string;
  enabled: boolean;
  config: Record<string, unknown>;
}

async function loadWebhookTriggers(
  workflowId: string
): Promise<WebhookTrigger[]> {
  const data = await hasuraAdminRequest<{
    workflow_triggers: WebhookTrigger[];
  }>(
    `query WebhookTriggers($workflowId: uuid!) {
      workflow_triggers(
        where: {
          workflow_id: { _eq: $workflowId }
          type: { _eq: webhook }
          enabled: { _eq: true }
        }
      ) { id enabled config }
    }`,
    { workflowId }
  );
  return data.workflow_triggers ?? [];
}

async function handle(request: Request, workflowId: string) {
  if (!hasAdminAccess()) {
    return NextResponse.json(
      {
        message:
          "Execution engine is not configured: NHOST_ADMIN_SECRET / Nhost subdomain+region are required on the server.",
      },
      { status: 500 }
    );
  }

  const url = new URL(request.url);
  const secret =
    request.headers.get("x-workflow-secret") ??
    url.searchParams.get("secret") ??
    "";

  let triggers: WebhookTrigger[];
  try {
    triggers = await loadWebhookTriggers(workflowId);
  } catch {
    return NextResponse.json(
      { message: "Unable to resolve webhook trigger." },
      { status: 404 }
    );
  }

  if (triggers.length === 0) {
    return NextResponse.json(
      { message: "No enabled webhook trigger for this workflow." },
      { status: 404 }
    );
  }

  const valid = triggers.some((t) =>
    safeEqual(String(t.config?.secret ?? ""), secret)
  );
  if (!valid) {
    return NextResponse.json(
      { message: "Invalid or missing webhook secret." },
      { status: 401 }
    );
  }

  try {
    const result = await runWorkflowByWebhook(workflowId);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message =
      err instanceof Error ? err.message : "Webhook-triggered run failed.";
    return NextResponse.json({ message }, { status });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workflowId: string }> }
) {
  const { workflowId } = await context.params;
  return handle(request, workflowId);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ workflowId: string }> }
) {
  const { workflowId } = await context.params;
  return handle(request, workflowId);
}