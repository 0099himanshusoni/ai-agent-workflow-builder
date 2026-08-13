import { gql } from "@apollo/client";

export type MembershipRole = "owner" | "editor" | "viewer";

export type WorkflowStatus = "active" | "archived";

export const WORKFLOW_STATUSES: WorkflowStatus[] = ["active", "archived"];

export interface OrgMember {
  role: MembershipRole;
}

export interface Organization {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  org_members: OrgMember[];
}

export interface Workflow {
  id: string;
  name: string;
  description: string | null;
  status: WorkflowStatus;
  created_at: string;
  updated_at: string;
}

/**
 * Loads the authenticated user's organizations.
 *
 * Permission note: the `organizations` select permission (Task 5) scopes rows
 * to those where the caller is an org member via `org_members.user_id`. No
 * explicit `where` is needed — Hasura applies the filter from the JWT's
 * `X-Hasura-User-Id`. The nested `org_members` is readable by owner/editor/
 * viewer (SELECT only), so the caller's membership role is available to all
 * roles and used to gate edit controls.
 */
export const MY_ORGANIZATIONS = gql`
  query MyOrganizations {
    organizations(order_by: { name: asc }) {
      id
      name
      created_at
      updated_at
      org_members {
        role
      }
    }
  }
`;

export const ORG_WORKFLOWS = gql`
  query OrgWorkflows($orgId: uuid!) {
    workflows(
      where: { org_id: { _eq: $orgId } }
      order_by: { updated_at: desc }
    ) {
      id
      name
      description
      status
      created_at
      updated_at
    }
  }
`;

export const CREATE_WORKFLOW = gql`
  mutation CreateWorkflow($object: workflows_insert_input!) {
    insert_workflows_one(object: $object) {
      id
      name
      description
      status
      org_id
      created_at
      updated_at
    }
  }
`;

export const UPDATE_WORKFLOW = gql`
  mutation UpdateWorkflow($id: uuid!, $set: workflows_set_input!) {
    update_workflows_by_pk(pk_columns: { id: $id }, _set: $set) {
      id
      name
      description
      status
      updated_at
    }
  }
`;

export const DELETE_WORKFLOW = gql`
  mutation DeleteWorkflow($id: uuid!) {
    delete_workflows_by_pk(id: $id) {
      id
    }
  }
`;
