import { NextResponse } from "next/server";
import { getNhostServerClient } from "@/lib/nhost/server";
import { hasAdminAccess } from "@/lib/hasura/admin";
import { runWorkflow } from "@/lib/engine/executor";
import { HttpError } from "@/lib/engine/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ActionBody {
  action?: { name?: string };
  input?: { workflow_id?: string };
  session_variables?: Record<string, string>;
}

async function resolveUserId(
  sessionVariables?: Record<string, string>
): Promise<string | null> {
  const fromAction = sessionVariables?.["x-hasura-user-id"];
  if (fromAction) return fromAction;

  // Fallback for direct (non-Hasura) invocation during local testing: derive
  // the user from the verified Nhost session cookie. Never trust a client body.
  try {
    const nhost = await getNhostServerClient();
    const resp = await nhost.auth.getUser();
    const uid = resp?.body?.id;
    return uid ?? null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!hasAdminAccess()) {
    return NextResponse.json(
      {
        message:
          "Execution engine is not configured: NHOST_ADMIN_SECRET / Nhost subdomain+region are required on the server.",
      },
      { status: 500 }
    );
  }

  let body: ActionBody;
  try {
    body = (await request.json()) as ActionBody;
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  const workflowId = body.input?.workflow_id;
  if (!workflowId) {
    return NextResponse.json(
      { message: "workflow_id is required." },
      { status: 400 }
    );
  }

  const userId = await resolveUserId(body.session_variables);
  if (!userId) {
    return NextResponse.json(
      { message: "Unauthenticated." },
      { status: 401 }
    );
  }

  try {
    const result = await runWorkflow(userId, workflowId);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message =
      err instanceof Error ? err.message : "Workflow execution failed.";
    return NextResponse.json({ message }, { status });
  }
}
