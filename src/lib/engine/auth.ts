import { hasuraAdminRequest } from "@/lib/hasura/admin";
import { HttpError } from "@/lib/engine/errors";

export type MembershipRole = "owner" | "editor" | "viewer";

export interface AuthResult {
  organizationId: string;
  role: MembershipRole;
}

/**
 * Layer 1 authorization. Resolves the workflow, confirms it belongs to an
 * organization the caller is a member of, and requires owner/editor. Viewers
 * and members of other organizations are rejected. Never trusts client-supplied
 * organization_id or role; both are derived from the database.
 */
export async function authorize(
  userId: string,
  workflowId: string
): Promise<AuthResult> {
  const wf = await hasuraAdminRequest<{
    workflows_by_pk: { id: string; org_id: string } | null;
  }>(
    `query Workflow($id: uuid!) {
      workflows_by_pk(id: $id) { id org_id }
    }`,
    { id: workflowId }
  );

  const workflow = wf.workflows_by_pk;
  if (!workflow) {
    throw new HttpError(404, "Workflow not found.");
  }

  const mem = await hasuraAdminRequest<{
    org_members: Array<{ role: MembershipRole }>;
  }>(
    `query Membership($org: uuid!, $uid: uuid!) {
      org_members(
        where: { org_id: { _eq: $org }, user_id: { _eq: $uid } }
      ) { role }
    }`,
    { org: workflow.org_id, uid: userId }
  );

  const role = mem.org_members[0]?.role;
  if (!role || role === "viewer") {
    throw new HttpError(
      403,
      "You do not have permission to run this workflow."
    );
  }

  return { organizationId: workflow.org_id, role };
}
