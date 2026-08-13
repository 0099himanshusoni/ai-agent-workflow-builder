import { hasuraAdminRequest } from "@/lib/hasura/admin";
import { HttpError } from "@/lib/engine/errors";
import { authorize, type MembershipRole } from "@/lib/engine/auth";
import { reserveQuota } from "@/lib/engine/quota";
import {
  executeLlmCall,
  executeHttpRequest,
  executeDbWrite,
  executeNotify,
  evaluateCondition,
} from "@/lib/engine/steps";
import type {
  StepResult,
  StepType,
  WorkflowRunStatus,
  WorkflowStepRow,
} from "@/lib/engine/types";

const PRIVILEGED_STEPS: StepType[] = ["db_write", "notify"];

/* ------------------------------------------------------------------ */
/* Persistence helpers (all via server admin client)                  */
/* ------------------------------------------------------------------ */

async function createRun(workflowId: string): Promise<string> {
  const res = await hasuraAdminRequest<{
    insert_workflow_runs_one: { id: string };
  }>(
    `mutation CreateRun($workflowId: uuid!) {
      insert_workflow_runs_one(
        object: { workflow_id: $workflowId, status: pending }
      ) { id }
    }`,
    { workflowId }
  );
  return res.insert_workflow_runs_one.id;
}

async function setRun(
  runId: string,
  set: Record<string, unknown>
): Promise<void> {
  await hasuraAdminRequest(
    `mutation SetRun($id: uuid!, $set: workflow_runs_set_input!) {
      update_workflow_runs_by_pk(pk_columns: { id: $id }, _set: $set) { id }
    }`,
    { id: runId, set }
  );
}

interface RunRow {
  id: string;
  workflow_id: string;
  status: WorkflowRunStatus;
}

async function getRun(runId: string): Promise<RunRow | null> {
  const res = await hasuraAdminRequest<{
    workflow_runs_by_pk: RunRow | null;
  }>(
    `query RunById($id: uuid!) {
      workflow_runs_by_pk(id: $id) { id workflow_id status }
    }`,
    { id: runId }
  );
  return res.workflow_runs_by_pk ?? null;
}

async function getWorkflow(workflowId: string): Promise<{ id: string; org_id: string } | null> {
  const res = await hasuraAdminRequest<{
    workflows_by_pk: { id: string; org_id: string } | null;
  }>(
    `query WorkflowById($id: uuid!) {
      workflows_by_pk(id: $id) { id org_id }
    }`,
    { id: workflowId }
  );
  return res.workflows_by_pk ?? null;
}

interface StepRunRow {
  id: string;
  workflow_run_id: string;
  workflow_step_id: string;
  status: string;
  approved_by: string | null;
}

async function getStepRun(stepRunId: string): Promise<StepRunRow | null> {
  const res = await hasuraAdminRequest<{ step_runs_by_pk: StepRunRow | null }>(
    `query StepRunById($id: uuid!) {
      step_runs_by_pk(id: $id) {
        id
        workflow_run_id
        workflow_step_id
        status
        approved_by
      }
    }`,
    { id: stepRunId }
  );
  return res.step_runs_by_pk ?? null;
}

async function getStep(stepId: string): Promise<WorkflowStepRow | null> {
  const res = await hasuraAdminRequest<{
    workflow_steps_by_pk: WorkflowStepRow | null;
  }>(
    `query StepById($id: uuid!) {
      workflow_steps_by_pk(id: $id) {
        id
        workflow_id
        name
        type
        position
        config
      }
    }`,
    { id: stepId }
  );
  return res.workflow_steps_by_pk ?? null;
}

async function loadSteps(workflowId: string): Promise<WorkflowStepRow[]> {
  const res = await hasuraAdminRequest<{
    workflow_steps: WorkflowStepRow[];
  }>(
    `query LoadSteps($workflowId: uuid!) {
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
    }`,
    { workflowId }
  );
  return res.workflow_steps ?? [];
}

async function createStepRun(
  runId: string,
  stepId: string,
  input: unknown,
  status: "running" | "skipped" = "running"
): Promise<string> {
  const res = await hasuraAdminRequest<{
    insert_step_runs_one: { id: string };
  }>(
    `mutation CreateStep($runId: uuid!, $stepId: uuid!, $input: jsonb!, $status: step_run_status!) {
      insert_step_runs_one(
        object: {
          workflow_run_id: $runId
          workflow_step_id: $stepId
          status: $status
          input: $input
          started_at: "now()"
        }
      ) { id }
    }`,
    { runId, stepId, input, status }
  );
  return res.insert_step_runs_one.id;
}

async function setStep(
  stepRunId: string,
  set: Record<string, unknown>
): Promise<void> {
  await hasuraAdminRequest(
    `mutation SetStep($id: uuid!, $set: step_runs_set_input!) {
      update_step_runs_by_pk(pk_columns: { id: $id }, _set: $set) { id }
    }`,
    { id: stepRunId, set }
  );
}

/** Atomic claim of a paused approval gate; returns false if already claimed. */
async function claimApproval(stepRunId: string, userId: string): Promise<boolean> {
  const res = await hasuraAdminRequest<{ update_step_runs: { affected_rows: number } }>(
    `mutation ClaimApproval($id: uuid!, $uid: uuid!) {
      update_step_runs(
        where: {
          id: { _eq: $id }
          status: { _eq: paused }
          approved_by: { _is_null: true }
        }
        _set: {
          status: completed
          approved_by: $uid
          approved_at: "now()"
          output: { approved: true }
        }
      ) { affected_rows }
    }`,
    { id: stepRunId, uid: userId }
  );
  return res.update_step_runs.affected_rows === 1;
}

/** Atomic resume of a paused run; returns false if another request resumed it. */
async function resumeRun(runId: string): Promise<boolean> {
  const res = await hasuraAdminRequest<{
    update_workflow_runs: { affected_rows: number };
  }>(
    `mutation ResumeRun($id: uuid!) {
      update_workflow_runs(
        where: { id: { _eq: $id }, status: { _eq: paused } }
        _set: { status: running }
      ) { affected_rows }
    }`,
    { id: runId }
  );
  return res.update_workflow_runs.affected_rows === 1;
}

async function loadPriorOutput(
  runId: string,
  beforePosition: number
): Promise<unknown> {
  const res = await hasuraAdminRequest<{
    step_runs: Array<{ output: unknown }>;
  }>(
    `query PriorOutput($runId: uuid!, $pos: Int!) {
      step_runs(
        where: {
          workflow_run_id: { _eq: $runId }
          workflow_step: { position: { _lt: $pos } }
        }
        order_by: { workflow_step: { position: desc } }
        limit: 1
      ) { output }
    }`,
    { runId, pos: beforePosition }
  );
  return res.step_runs?.[0]?.output ?? null;
}

function extractAttempts(result: StepResult): number {
  if (result.output && typeof result.output === "object" && "attempts" in result.output) {
    const a = (result.output as Record<string, unknown>).attempts;
    if (typeof a === "number" && a >= 1) return a;
  }
  return 1;
}

/* ------------------------------------------------------------------ */
/* Shared sequential executor                                         */
/* ------------------------------------------------------------------ */

/**
 * Executes steps from startIndex onwards in persisted position order. Persists
 * every step_run, retries external calls, pauses on approval_gate, skips on a
 * false conditional_branch, and fails safely on error. Returns the state it set
 * on the run.
 */
async function executeSteps(opts: {
  runId: string;
  steps: WorkflowStepRow[];
  startIndex: number;
  role: MembershipRole;
  prevOutput: unknown;
}): Promise<WorkflowRunStatus> {
  const { runId, steps, startIndex, role } = opts;
  let prevOutput = opts.prevOutput;

  for (let i = startIndex; i < steps.length; i++) {
    const step = steps[i];
    const stepRunId = await createStepRun(runId, step.id, prevOutput);

    if (step.type === "approval_gate") {
      await setStep(stepRunId, { status: "paused" });
      await setRun(runId, { status: "paused", paused_at: "now()" });
      return "paused";
    }

    if (step.type === "conditional_branch") {
      const pass = evaluateCondition(step.config, prevOutput);
      if (pass) {
        await setStep(stepRunId, {
          status: "completed",
          output: { condition_result: true },
          completed_at: "now()",
        });
        prevOutput = { condition_result: true };
        continue;
      }
      await setStep(stepRunId, {
        status: "completed",
        output: { condition_result: false, action: "skip_remaining" },
        completed_at: "now()",
      });
      for (const remaining of steps.slice(i + 1)) {
        await createStepRun(runId, remaining.id, null, "skipped");
      }
      await setRun(runId, { status: "completed", completed_at: "now()" });
      return "completed";
    }

    if (PRIVILEGED_STEPS.includes(step.type) && role !== ("owner" as MembershipRole)) {
      const msg = `Step '${step.type}' requires owner role.`;
      await setStep(stepRunId, { status: "failed", error: msg, attempt_count: 1 });
      await setRun(runId, { status: "failed", error: msg });
      return "failed";
    }

    let result: StepResult = { output: null, error: null };
    switch (step.type) {
      case "llm_call":
        result = await executeLlmCall(step.config, prevOutput);
        break;
      case "http_request":
        result = await executeHttpRequest(step.config);
        break;
      case "db_write":
        result = await executeDbWrite(step.config, prevOutput, runId);
        break;
      case "notify":
        result = await executeNotify(step.config, prevOutput);
        break;
      default:
        result = { output: null, error: `Unsupported step type: ${step.type}` };
    }

    const attempts = extractAttempts(result);

    if (result.error) {
      await setStep(stepRunId, {
        status: "failed",
        error: result.error,
        attempt_count: attempts,
        completed_at: "now()",
      });
      await setRun(runId, { status: "failed", error: result.error });
      return "failed";
    }

    await setStep(stepRunId, {
      status: "completed",
      output: result.output,
      attempt_count: attempts,
      completed_at: "now()",
    });
    prevOutput = result.output;
  }

  await setRun(runId, { status: "completed", completed_at: "now()" });
  return "completed";
}

/* ------------------------------------------------------------------ */
/* Entry points                                                       */
/* ------------------------------------------------------------------ */

async function startAndExecute(opts: {
  workflowId: string;
  organizationId: string;
  role: MembershipRole;
}): Promise<{ workflow_run_id: string; status: WorkflowRunStatus }> {
  const quota = await reserveQuota(opts.organizationId);
  if (!quota.reserved) {
    throw new HttpError(429, "Organization quota exhausted. Run rejected.");
  }

  const runId = await createRun(opts.workflowId);
  await setRun(runId, { status: "running", started_at: "now()" });

  const steps = await loadSteps(opts.workflowId);
  const status = await executeSteps({
    runId,
    steps,
    startIndex: 0,
    role: opts.role,
    prevOutput: null,
  });
  return { workflow_run_id: runId, status };
}

/**
 * Public user entry: manual trigger via the triggerWorkflowRun Action.
 * Layer 1 auth (org membership + owner/editor role) happens server-side.
 */
export async function runWorkflow(
  userId: string,
  workflowId: string
): Promise<{ workflow_run_id: string; status: WorkflowRunStatus }> {
  const { organizationId, role } = await authorize(userId, workflowId);
  return startAndExecute({ workflowId, organizationId, role });
}

/**
 * Non-manual (webhook) entry. The caller is external and already validated via
 * the workflow's webhook secret; the workflow+org are derived from the DB. Acts
 * as owner-level so an org's own authenticated webhook can run privileged
 * steps, but the workflow is still org-scoped and quota still applies.
 */
export async function runWorkflowByWebhook(
  workflowId: string
): Promise<{ workflow_run_id: string; status: WorkflowRunStatus }> {
  const wf = await getWorkflow(workflowId);
  if (!wf) {
    throw new HttpError(404, "Workflow not found.");
  }
  return startAndExecute({
    workflowId,
    organizationId: wf.org_id,
    role: "owner",
  });
}

/**
 * approveStep entry: authorize, validate, atomically approve the gate, resume
 * the run, and continue execution from the step after the gate.
 */
export async function approveAndContinue(
  userId: string,
  workflowRunId: string,
  stepRunId: string
): Promise<{ workflow_run_id: string; status: WorkflowRunStatus }> {
  const run = await getRun(workflowRunId);
  if (!run) {
    throw new HttpError(404, "Workflow run not found.");
  }

  const { role } = await authorize(userId, run.workflow_id);

  const stepRun = await getStepRun(stepRunId);
  if (!stepRun || stepRun.workflow_run_id !== workflowRunId) {
    throw new HttpError(404, "Step run not found for this workflow run.");
  }
  const gate = await getStep(stepRun.workflow_step_id);
  if (!gate || gate.type !== "approval_gate") {
    throw new HttpError(400, "The specified step is not an approval gate.");
  }
  if (run.status !== "paused") {
    throw new HttpError(400, "The workflow run is not paused.");
  }
  if (stepRun.status !== "paused") {
    throw new HttpError(400, "The approval step is not awaiting approval.");
  }

  const claimed = await claimApproval(stepRunId, userId);
  if (!claimed) {
    throw new HttpError(409, "Approval already processed for this step.");
  }

  const resumed = await resumeRun(workflowRunId);
  if (!resumed) {
    const current = await getRun(workflowRunId);
    return {
      workflow_run_id: workflowRunId,
      status: current?.status ?? "failed",
    };
  }

  const steps = await loadSteps(run.workflow_id);
  const gateIndex = steps.findIndex((s) => s.id === gate.id);
  if (gateIndex === -1) {
    await setRun(workflowRunId, { status: "failed", error: "Approval step missing from workflow." });
    return { workflow_run_id: workflowRunId, status: "failed" };
  }

  const prevOutput = await loadPriorOutput(workflowRunId, gate.position);
  const status = await executeSteps({
    runId: workflowRunId,
    steps,
    startIndex: gateIndex + 1,
    role,
    prevOutput,
  });
  return { workflow_run_id: workflowRunId, status };
}