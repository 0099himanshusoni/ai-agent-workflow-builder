import { gql } from "@apollo/client";

/**
 * Step types — must exactly match the PostgreSQL enum `workflow_step_type`.
 * Do not add or rename values; the database is the source of truth.
 */
export type StepType =
  | "llm_call"
  | "http_request"
  | "db_write"
  | "notify"
  | "conditional_branch"
  | "approval_gate";

export const STEP_TYPES: StepType[] = [
  "llm_call",
  "http_request",
  "db_write",
  "notify",
  "conditional_branch",
  "approval_gate",
];

export type WorkflowStatus = "active" | "archived";

export interface Workflow {
  id: string;
  name: string;
  description: string | null;
  status: WorkflowStatus;
  created_at: string;
  updated_at: string;
  org_id: string;
}

export interface WorkflowStep {
  id: string;
  workflow_id: string;
  name: string;
  type: StepType;
  position: number;
  config: Record<string, unknown> | null;
}

export const GET_WORKFLOW = gql`
  query GetWorkflow($id: uuid!) {
    workflows_by_pk(id: $id) {
      id
      name
      description
      status
      created_at
      updated_at
      org_id
    }
  }
`;

export const GET_WORKFLOW_STEPS = gql`
  query GetWorkflowSteps($workflowId: uuid!) {
    workflow_steps(
      where: { workflow_id: { _eq: $workflowId } }
      order_by: { position: asc }
    ) {
      id
      workflow_id
      name
      type
      position
      config
    }
  }
`;

export const CREATE_WORKFLOW_STEP = gql`
  mutation CreateWorkflowStep($object: workflow_steps_insert_input!) {
    insert_workflow_steps_one(object: $object) {
      id
      workflow_id
      name
      type
      position
      config
    }
  }
`;

export const UPDATE_WORKFLOW_STEP = gql`
  mutation UpdateWorkflowStep($id: uuid!, $set: workflow_steps_set_input!) {
    update_workflow_steps_by_pk(pk_columns: { id: $id }, _set: $set) {
      id
      name
      type
      position
      config
    }
  }
`;

export const DELETE_WORKFLOW_STEP = gql`
  mutation DeleteWorkflowStep($id: uuid!) {
    delete_workflow_steps_by_pk(id: $id) {
      id
    }
  }
`;
