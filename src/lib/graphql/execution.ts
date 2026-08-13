import { gql } from "@apollo/client";

export interface TriggerWorkflowRunResult {
  workflow_run_id: string;
  status: string;
}

export const RUN_WORKFLOW = gql`
  mutation TriggerWorkflowRun($workflowId: uuid!) {
    triggerWorkflowRun(args: { workflow_id: $workflowId }) {
      workflow_run_id
      status
    }
  }
`;

export const APPROVE_STEP = gql`
  mutation ApproveStep($workflowRunId: uuid!, $stepRunId: uuid!) {
    approveStep(
      args: { workflow_run_id: $workflowRunId, step_run_id: $stepRunId }
    ) {
      workflow_run_id
      status
    }
  }
`;

export type StepRunStatus =
  | "pending"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "skipped";

export interface StepRunLive {
  id: string;
  workflow_run_id: string;
  workflow_step_id: string;
  status: StepRunStatus;
  input: unknown;
  output: unknown;
  error: string | null;
  attempt_count: number;
  approved_by: string | null;
  approved_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  workflow_step: {
    id: string;
    name: string;
    type: string;
    position: number;
  } | null;
}

export interface WorkflowRunLive {
  id: string;
  workflow_id: string;
  status: string;
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
  paused_at: string | null;
}

export const STEP_RUNS_SUBSCRIPTION = gql`
  subscription StepRuns($workflowRunId: uuid!) {
    step_runs(
      where: { workflow_run_id: { _eq: $workflowRunId } }
      order_by: { created_at: asc }
    ) {
      id
      workflow_run_id
      workflow_step_id
      status
      input
      output
      error
      attempt_count
      approved_by
      approved_at
      started_at
      completed_at
      workflow_step {
        id
        name
        type
        position
      }
    }
  }
`;

export const WORKFLOW_RUN_SUBSCRIPTION = gql`
  subscription WorkflowRun($id: uuid!) {
    workflow_runs_by_pk(id: $id) {
      id
      workflow_id
      status
      error
      started_at
      completed_at
      paused_at
    }
  }
`;