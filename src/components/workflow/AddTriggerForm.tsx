"use client";

import { useState } from "react";
import {
  TRIGGER_TYPES,
  type TriggerType,
  type WorkflowTrigger,
} from "@/lib/graphql/triggers";

type DbEvent = "insert" | "update" | "delete";
const DB_EVENTS: DbEvent[] = ["insert", "update", "delete"];
const HTTP_METHODS = ["POST", "GET", "PUT", "PATCH", "DELETE"];

function defaultFields(type: TriggerType): Record<string, string> {
  switch (type) {
    case "webhook":
      return { method: "POST", path: "", secret: "" };
    case "scheduled":
      return { cron: "" };
    case "database_event":
      return { table: "", event: "insert" as DbEvent };
    default:
      return {};
  }
}

function fieldsFromConfig(
  type: TriggerType,
  config: Record<string, unknown> | null
): Record<string, string> {
  const c = config ?? {};
  switch (type) {
    case "webhook":
      return {
        method: String(c.method ?? "POST"),
        path: String(c.path ?? ""),
        secret: String(c.secret ?? ""),
      };
    case "scheduled":
      return { cron: String(c.cron ?? "") };
    case "database_event":
      return {
        table: String(c.table ?? ""),
        event: (String(c.event ?? "insert") as DbEvent),
      };
    default:
      return {};
  }
}

function buildConfig(
  type: TriggerType,
  fields: Record<string, string>
): Record<string, unknown> {
  switch (type) {
    case "manual":
      return {};
    case "webhook":
      return {
        method: fields.method,
        path: fields.path,
        ...(fields.secret ? { secret: fields.secret } : {}),
      };
    case "scheduled":
      return { cron: fields.cron };
    case "database_event":
      return { table: fields.table, event: fields.event };
  }
}

function validate(
  type: TriggerType,
  fields: Record<string, string>
): string | null {
  if (type === "webhook") {
    if (!fields.path.trim()) return "Webhook path is required.";
    if (!fields.path.startsWith("/"))
      return "Webhook path must start with '/'.";
    if (!HTTP_METHODS.includes(fields.method))
      return "Invalid HTTP method.";
  }
  if (type === "scheduled") {
    if (!fields.cron.trim()) return "Cron expression is required.";
    const parts = fields.cron.trim().split(/\s+/);
    if (parts.length !== 5) return "Cron must have exactly 5 fields.";
    if (parts.some((p) => p.length === 0)) return "Cron has an empty field.";
  }
  if (type === "database_event") {
    if (!fields.table.trim()) return "Watched table is required.";
    if (!DB_EVENTS.includes(fields.event as DbEvent))
      return "Invalid database event type.";
  }
  return null;
}

export function AddTriggerForm({
  initial,
  canEdit,
  saving,
  error,
  onSave,
  onCancel,
}: {
  initial?: WorkflowTrigger | null;
  canEdit: boolean;
  saving: boolean;
  error: string | null;
  onSave: (values: {
    type: TriggerType;
    config: Record<string, unknown>;
    enabled: boolean;
  }) => void;
  onCancel: () => void;
}) {
  const [type, setType] = useState<TriggerType>(initial?.type ?? "manual");
  const [enabled, setEnabled] = useState<boolean>(initial?.enabled ?? true);
  const [fields, setFields] = useState<Record<string, string>>(() =>
    fieldsFromConfig(type, initial?.config ?? null)
  );
  const [validation, setValidation] = useState<string | null>(null);

  function changeType(next: TriggerType) {
    setType(next);
    setFields(defaultFields(next));
    setValidation(null);
  }

  function submit() {
    const v = validate(type, fields);
    if (v) {
      setValidation(v);
      return;
    }
    setValidation(null);
    onSave({ type, config: buildConfig(type, fields), enabled });
  }

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
      >
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          {initial ? "Edit trigger" : "Add trigger"}
        </h2>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Type
            </label>
            <select
              value={type}
              onChange={(e) => changeType(e.target.value as TriggerType)}
              disabled={!canEdit}
              className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
            >
              {TRIGGER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {type === "manual" ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Manual triggers run on demand by the user. No extra configuration
              is required.
            </p>
          ) : null}

          {type === "webhook" ? (
            <>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Method
                </label>
                <select
                  value={fields.method ?? "POST"}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, method: e.target.value }))
                  }
                  disabled={!canEdit}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
                >
                  {HTTP_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Path
                </label>
                <input
                  value={fields.path ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, path: e.target.value }))
                  }
                  disabled={!canEdit}
                  placeholder="/hooks/my-workflow"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Secret
                </label>
                <input
                  value={fields.secret ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, secret: e.target.value }))
                  }
                  disabled={!canEdit}
                  placeholder="shared secret (optional)"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 font-mono text-xs text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
                />
                <p className="mt-1 text-xs text-zinc-400">
                  Stored in config. Masked in the list; never logged by the
                  client.
                </p>
              </div>
            </>
          ) : null}

          {type === "scheduled" ? (
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Cron expression
              </label>
              <input
                value={fields.cron ?? ""}
                onChange={(e) =>
                  setFields((f) => ({ ...f, cron: e.target.value }))
                }
                disabled={!canEdit}
                placeholder="0 * * * *"
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 font-mono text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
              />
              <p className="mt-1 text-xs text-zinc-400">
                Standard 5-field cron (minute hour day month weekday).
              </p>
            </div>
          ) : null}

          {type === "database_event" ? (
            <>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Watched table
                </label>
                <input
                  value={fields.table ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, table: e.target.value }))
                  }
                  disabled={!canEdit}
                  placeholder="public.orders"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 font-mono text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Event
                </label>
                <select
                  value={fields.event ?? "insert"}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, event: e.target.value }))
                  }
                  disabled={!canEdit}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100 disabled:opacity-60"
                >
                  {DB_EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}

          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              disabled={!canEdit}
            />
            Enabled
          </label>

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
            disabled={saving}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !canEdit}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : initial ? "Save" : "Add trigger"}
          </button>
        </div>
      </form>
    </div>
  );
}
