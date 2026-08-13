"use client";

import { useState } from "react";
import {
  type TriggerType,
  type WorkflowTrigger,
} from "@/lib/graphql/triggers";
import { AddTriggerForm } from "@/components/workflow/AddTriggerForm";

const TYPE_LABELS: Record<TriggerType, string> = {
  manual: "Manual",
  webhook: "Webhook",
  scheduled: "Scheduled",
  database_event: "Database Event",
};

const TYPE_STYLES: Record<TriggerType, string> = {
  manual:
    "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  webhook:
    "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  scheduled:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  database_event:
    "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
};

function summarize(t: WorkflowTrigger): string {
  const c = t.config ?? {};
  switch (t.type) {
    case "manual":
      return "Runs on demand by a user";
    case "webhook": {
      const method = String(c.method ?? "POST");
      const path = String(c.path ?? "");
      return `${method} ${path || "(no path)"}`;
    }
    case "scheduled":
      return `cron: ${String(c.cron ?? "")}`;
    case "database_event":
      return `${String(c.table ?? "")} → ${String(c.event ?? "").toUpperCase()}`;
  }
}

export function TriggerPanel({
  triggers,
  canEdit,
  saving,
  error,
  onAdd,
  onEdit,
  onDelete,
  onClose,
}: {
  triggers: WorkflowTrigger[];
  canEdit: boolean;
  saving: boolean;
  error: string | null;
  onAdd: (values: {
    type: TriggerType;
    config: Record<string, unknown>;
    enabled: boolean;
  }) => void;
  onEdit: (
    id: string,
    values: {
      type: TriggerType;
      config: Record<string, unknown>;
      enabled: boolean;
    }
  ) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<WorkflowTrigger | null>(null);

  function openAdd() {
    setEditing(null);
    setShowForm(true);
  }

  function openEdit(t: WorkflowTrigger) {
    setEditing(t);
    setShowForm(true);
  }

  function handleSave(values: {
    type: TriggerType;
    config: Record<string, unknown>;
    enabled: boolean;
  }) {
    if (editing) {
      onEdit(editing.id, values);
    } else {
      onAdd(values);
    }
    setShowForm(false);
    setEditing(null);
  }

  return (
    <div className="flex h-full flex-col bg-white dark:bg-neutral-900">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-neutral-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Triggers ({triggers.length})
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
        {triggers.length === 0 ? (
          <p className="text-sm text-zinc-400">
            No triggers yet.{" "}
            {canEdit ? "Add one to start the workflow automatically." : ""}
          </p>
        ) : (
          triggers.map((t) => (
            <div
              key={t.id}
              className="rounded-lg border border-zinc-200 p-3 dark:border-neutral-700"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    TYPE_STYLES[t.type]
                  }`}
                >
                  {TYPE_LABELS[t.type]}
                </span>
                <span
                  className={`text-xs font-medium ${
                    t.enabled
                      ? "text-green-600 dark:text-green-400"
                      : "text-zinc-400"
                  }`}
                >
                  {t.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-xs text-zinc-600 dark:text-zinc-300">
                {summarize(t)}
              </p>
              {canEdit ? (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(t)}
                    className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("Delete this trigger?")) onDelete(t.id);
                    }}
                    className="rounded-md border border-red-300 px-2.5 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
                  >
                    Delete
                  </button>
                </div>
              ) : null}
            </div>
          ))
        )}
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : null}
      </div>

      {canEdit ? (
        <div className="border-t border-zinc-200 p-4 dark:border-neutral-800">
          <button
            type="button"
            onClick={openAdd}
            disabled={saving}
            className="w-full rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
          >
            + Add trigger
          </button>
        </div>
      ) : (
        <div className="border-t border-zinc-200 p-4 text-xs text-zinc-400 dark:border-neutral-800">
          You have read-only access to triggers.
        </div>
      )}

      {showForm ? (
        <AddTriggerForm
          initial={editing}
          canEdit={canEdit}
          saving={saving}
          error={error}
          onSave={handleSave}
          onCancel={() => {
            setShowForm(false);
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}
