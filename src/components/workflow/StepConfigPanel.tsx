"use client";

import { useState } from "react";
import {
  STEP_TYPES,
  type StepType,
  type WorkflowStep,
} from "@/lib/graphql/workflowEditor";

export interface StepConfigValues {
  name: string;
  type: StepType;
  config: Record<string, unknown>;
}

export function StepConfigPanel({
  step,
  canEdit,
  saving,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  step: WorkflowStep;
  canEdit: boolean;
  saving: boolean;
  error: string | null;
  onSave: (values: StepConfigValues) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(step.name);
  const [type, setType] = useState<StepType>(step.type);
  const [configText, setConfigText] = useState(() =>
    JSON.stringify(step.config ?? {}, null, 2)
  );
  const [validation, setValidation] = useState<string | null>(null);

  function handleSave() {
    let parsed: unknown;
    try {
      parsed = configText.trim() === "" ? {} : JSON.parse(configText);
    } catch {
      setValidation("Configuration is not valid JSON.");
      return;
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      setValidation("Configuration must be a JSON object.");
      return;
    }
    setValidation(null);
    onSave({ name: name.trim(), type, config: parsed as Record<string, unknown> });
  }

  return (
    <div className="flex h-full flex-col bg-white dark:bg-neutral-900">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-neutral-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Step settings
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

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div>
          <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Name
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!canEdit}
            className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Type
          </label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as StepType)}
            disabled={!canEdit}
            className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
          >
            {STEP_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Configuration (JSON)
          </label>
          <textarea
            value={configText}
            onChange={(e) => setConfigText(e.target.value)}
            disabled={!canEdit}
            rows={12}
            spellCheck={false}
            className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 font-mono text-xs text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
          />
          <p className="mt-1 text-xs text-zinc-400">
            Stored in workflow_steps.config (JSONB). Not executed in this task.
          </p>
        </div>

        {validation ? (
          <p className="text-sm text-red-600 dark:text-red-400">{validation}</p>
        ) : null}
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : null}
      </div>

      {canEdit ? (
        <div className="flex gap-2 border-t border-zinc-200 p-4 dark:border-neutral-800">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex-1 rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={saving}
            className="rounded-md border border-red-300 px-3 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-60 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
          >
            Delete
          </button>
        </div>
      ) : (
        <div className="border-t border-zinc-200 p-4 text-xs text-zinc-400 dark:border-neutral-800">
          You have read-only access to this workflow.
        </div>
      )}
    </div>
  );
}
