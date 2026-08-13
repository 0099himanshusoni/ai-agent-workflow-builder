import { gql } from "@apollo/client";

/**
 * Trigger types — must exactly match the PostgreSQL enum `trigger_type`.
 * Do not add or rename values; the database is the source of truth.
 */
export type TriggerType =
  | "manual"
  | "webhook"
  | "scheduled"
  | "database_event";

export const TRIGGER_TYPES: TriggerType[] = [
  "manual",
  "webhook",
  "scheduled",
  "database_event",
];

export interface WorkflowTrigger {
  id: string;
  workflow_id: string;
  type: TriggerType;
  config: Record<string, unknown> | null;
  enabled: boolean;
  created_at: string;
}

export type TriggerConfigValues = {
  type: TriggerType;
  config: Record<string, unknown>;
  enabled: boolean;
};

export const GET_WORKFLOW_TRIGGERS = gql`
  query GetWorkflowTriggers($workflowId: uuid!) {
    workflow_triggers(
      where: { workflow_id: { _eq: $workflowId } }
      order_by: { created_at: asc }
    ) {
      id
      workflow_id
      type
      config
      enabled
      created_at
    }
  }
`;

export const CREATE_WORKFLOW_TRIGGER = gql`
  mutation CreateWorkflowTrigger($object: workflow_triggers_insert_input!) {
    insert_workflow_triggers_one(object: $object) {
      id
      workflow_id
      type
      config
      enabled
      created_at
    }
  }
`;

export const UPDATE_WORKFLOW_TRIGGER = gql`
  mutation UpdateWorkflowTrigger($id: uuid!, $set: workflow_triggers_set_input!) {
    update_workflow_triggers_by_pk(pk_columns: { id: $id }, _set: $set) {
      id
      type
      config
      enabled
    }
  }
`;

export const DELETE_WORKFLOW_TRIGGER = gql`
  mutation DeleteWorkflowTrigger($id: uuid!) {
    delete_workflow_triggers_by_pk(id: $id) {
      id
    }
  }
`;
