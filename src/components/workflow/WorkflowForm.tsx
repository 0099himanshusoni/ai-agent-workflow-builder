"use client";

import { useState, type FormEvent } from "react";
import {
  WORKFLOW_STATUSES,
  type WorkflowStatus,
} from "@/lib/graphql/dashboard";

export interface WorkflowFormValues {
  name: string;
  description: string;
  status: WorkflowStatus;
}

export function WorkflowForm({
  mode,
  initial,
  onSubmit,
  onCancel,
  submitting,
  error,
}: {
  mode: "create" | "edit";
  initial: WorkflowFormValues;
  onSubmit: (values: WorkflowFormValues) => Promise<void>;
  onCancel: () => void;
  submitting: boolean;
  error: string | null;
}) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [status, setStatus] = useState<WorkflowStatus>(initial.status);
  const [validation, setValidation] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length === 0) {
      setValidation("Name is required.");
      return;
    }
    setValidation(null);
    await onSubmit({ name: name.trim(), description: description.trim(), status });
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
      >
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          {mode === "create" ? "Create workflow" : "Edit workflow"}
        </h2>

        <div className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="wf-name"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Name
            </label>
            <input
              id="wf-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100"
              placeholder="My agent workflow"
              required
            />
          </div>

          <div>
            <label
              htmlFor="wf-description"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Description
            </label>
            <textarea
              id="wf-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100"
              placeholder="What does this workflow do?"
            />
          </div>

          <div>
            <label
              htmlFor="wf-status"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Status
            </label>
            <select
              id="wf-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as WorkflowStatus)}
              className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100"
            >
              {WORKFLOW_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {validation ? (
            <p className="text-sm text-red-600 dark:text-red-400">
              {validation}
            </p>
          ) : null}
          {error ? (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : null}
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting
              ? "Saving…"
              : mode === "create"
                ? "Create"
                : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
