"use client";

import { useMemo, useState } from "react";
import { useSubscription, useMutation } from "@apollo/client/react";
import {
  APPROVE_STEP,
  STEP_RUNS_SUBSCRIPTION,
  WORKFLOW_RUN_SUBSCRIPTION,
  type StepRunLive,
  type WorkflowRunLive,
} from "@/lib/graphql/execution";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  running: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  completed:
    "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  failed: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  paused: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  skipped: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
};

function extractMessage(error: unknown): string {
  const e = error as {
    graphQLErrors?: Array<{ message?: string }>;
    message?: string;
  };
  if (e?.graphQLErrors && e.graphQLErrors.length > 0) {
    return e.graphQLErrors.map((g) => g.message ?? "Error").join("; ");
  }
  return e?.message ?? "Approval failed. Please try again.";
}

function summarize(step: StepRunLive): string {
  if (step.workflow_step?.type === "approval_gate") {
    if (step.status === "paused") {
      return "Paused — awaiting approval";
    }
    if (step.status === "completed") {
      if (step.approved_by) {
        return `Approved${step.approved_at ? ` at ${step.approved_at}` : ""}`;
      }
      return "Approved";
    }
  }
  if (step.status === "failed") {
    return step.error ?? "Step failed";
  }
  const out = step.output;
  if (out && typeof out === "object" && !Array.isArray(out)) {
    const text = JSON.stringify(out);
    return text.length > 120 ? `${text.slice(0, 120)}…` : text;
  }
  if (out != null) {
    return String(out);
  }
  return step.status;
}

export function LiveRunPanel({
  runId,
  canApprove,
  onClose,
}: {
  runId: string;
  canApprove: boolean;
  onClose: () => void;
}) {
  const runSub = useSubscription<{ workflow_runs_by_pk: WorkflowRunLive | null }>(
    WORKFLOW_RUN_SUBSCRIPTION,
    { variables: { id: runId } }
  );
  const stepsSub = useSubscription<{ step_runs: StepRunLive[] }>(
    STEP_RUNS_SUBSCRIPTION,
    { variables: { workflowRunId: runId } }
  );
  const [approveStep, approveState] = useMutation(APPROVE_STEP);
  const [approveError, setApproveError] = useState<string | null>(null);

  const run = runSub.data?.workflow_runs_by_pk ?? null;
  const steps = useMemo(
    () => stepsSub.data?.step_runs ?? [],
    [stepsSub.data]
  );

  const pendingGate = useMemo(
    () =>
      steps.find(
        (s) =>
          s.status === "paused" && s.workflow_step?.type === "approval_gate"
      ) ?? null,
    [steps]
  );
  const showApprove =
    canApprove && run?.status === "paused" && pendingGate !== null;

  async function handleApprove() {
    if (!pendingGate) return;
    setApproveError(null);
    try {
      await approveStep({
        variables: {
          workflowRunId: runId,
          stepRunId: pendingGate.id,
        },
      });
    } catch (err) {
      setApproveError(extractMessage(err));
    }
  }

  const loading = stepsSub.loading;

  return (
    <div className="flex h-full flex-col bg-white dark:bg-neutral-900">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-neutral-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Run status
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-zinc-400 transition hover:text-zinc-600 dark:hover:text-zinc-200"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-wide text-zinc-400">
            Workflow run
          </span>
          {run ? (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                STATUS_STYLES[run.status] ?? STATUS_STYLES.pending
              }`}
            >
              {run.status}
            </span>
          ) : null}
        </div>
        <p className="break-all font-mono text-xs text-zinc-500">{runId}</p>

        {run?.error ? (
          <p className="text-sm text-red-600 dark:text-red-400">{run.error}</p>
        ) : null}

        {loading && steps.length === 0 ? (
          <p className="text-sm text-zinc-400">Waiting for step data…</p>
        ) : (
          <div className="space-y-2">
            {steps.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border border-zinc-200 p-3 dark:border-neutral-700"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">
                    {s.workflow_step?.name ?? s.workflow_step_id}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      STATUS_STYLES[s.status] ?? STATUS_STYLES.pending
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {summarize(s)}
                </p>
                {s.attempt_count > 1 ? (
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                    {s.attempt_count} attempts
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}

        {showApprove ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
              Paused — awaiting approval
            </p>
            <button
              type="button"
              onClick={handleApprove}
              disabled={approveState.loading}
              className="mt-3 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {approveState.loading ? "Approving…" : "Approve and continue"}
            </button>
            {approveError ? (
              <p className="mt-2 text-sm text-red-600 dark:text-red-400">
                {approveError}
              </p>
            ) : null}
          </div>
        ) : null}

        {run?.status === "paused" && !pendingGate && (
          <p className="text-sm text-zinc-400">
            Run is paused (no pending approval gate found).
          </p>
        )}
      </div>

      <div className="border-t border-zinc-200 px-4 py-3 text-xs text-zinc-400 dark:border-neutral-800">
        {canApprove
          ? "Live status — updates without refresh."
          : "You have read-only access to this run."}
      </div>
    </div>
  );
}