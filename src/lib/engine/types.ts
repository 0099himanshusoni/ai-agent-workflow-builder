export type StepType =
  | "llm_call"
  | "http_request"
  | "db_write"
  | "notify"
  | "conditional_branch"
  | "approval_gate";

export type WorkflowRunStatus =
  | "pending"
  | "running"
  | "paused"
  | "completed"
  | "failed";

export type StepRunStatus =
  | "pending"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "skipped";

export interface WorkflowStepRow {
  id: string;
  workflow_id: string;
  name: string;
  type: StepType;
  position: number;
  config: Record<string, unknown>;
}

export interface SessionInfo {
  userId: string;
  role: string;
}

export interface StepResult {
  output: Record<string, unknown> | null;
  error: string | null;
}
