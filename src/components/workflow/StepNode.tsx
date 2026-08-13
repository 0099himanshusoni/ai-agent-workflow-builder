"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { StepType } from "@/lib/graphql/workflowEditor";

export type StepNodeData = {
  label: string;
  stepType: StepType;
  order: number;
};

export type StepNodeType = Node<StepNodeData, "step">;

const TYPE_STYLES: Record<StepType, string> = {
  llm_call:
    "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300",
  http_request:
    "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  db_write:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  notify:
    "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  conditional_branch:
    "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  approval_gate:
    "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300",
};

const TYPE_LABELS: Record<StepType, string> = {
  llm_call: "LLM Call",
  http_request: "HTTP Request",
  db_write: "DB Write",
  notify: "Notify",
  conditional_branch: "Conditional",
  approval_gate: "Approval Gate",
};

export function StepNode({ data, selected }: NodeProps<StepNodeType>) {
  return (
    <div
      className={`w-56 rounded-xl border bg-white p-3 shadow-sm dark:bg-neutral-900 ${
        selected
          ? "border-indigo-500 ring-2 ring-indigo-300"
          : "border-zinc-200 dark:border-neutral-700"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !bg-zinc-400"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-400">
          #{data.order + 1}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
            TYPE_STYLES[data.stepType]
          }`}
        >
          {TYPE_LABELS[data.stepType]}
        </span>
      </div>
      <p className="mt-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        {data.label}
      </p>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !bg-zinc-400"
      />
    </div>
  );
}
