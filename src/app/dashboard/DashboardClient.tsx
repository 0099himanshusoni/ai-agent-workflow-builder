"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "@apollo/client/react";
import { useAuth } from "@/lib/auth/auth-context";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { WorkflowForm, type WorkflowFormValues } from "@/components/workflow/WorkflowForm";
import { WorkflowSummary } from "@/components/workflow/WorkflowSummary";
import {
  MY_ORGANIZATIONS,
  ORG_WORKFLOWS,
  CREATE_WORKFLOW,
  UPDATE_WORKFLOW,
  DELETE_WORKFLOW,
  type Organization,
  type Workflow,
  type WorkflowStatus,
  type MembershipRole,
} from "@/lib/graphql/dashboard";

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

const STATUS_STYLES: Record<WorkflowStatus, string> = {
  active: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  archived:
    "bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300",
};

type FormState =
  | { mode: "create" }
  | { mode: "edit"; workflow: Workflow }
  | null;

export function DashboardClient({
  initialEmail,
  initialId,
}: {
  initialEmail: string;
  initialId: string;
}) {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/signin");
    }
  }, [authLoading, isAuthenticated, router]);

  const orgQuery = useQuery<{ organizations: Organization[] }>(
    MY_ORGANIZATIONS
  );
  const organizations = useMemo(
    () => orgQuery.data?.organizations ?? [],
    [orgQuery.data]
  );

  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const effectiveOrgId = selectedOrgId ?? organizations[0]?.id ?? null;
  const selectedOrg =
    organizations.find((o) => o.id === effectiveOrgId) ?? null;
  const role: MembershipRole | null =
    selectedOrg?.org_members?.[0]?.role ?? null;
  const canEdit = role === "owner" || role === "editor";

  const workflowsQuery = useQuery<{ workflows: Workflow[] }>(ORG_WORKFLOWS, {
    variables: { orgId: effectiveOrgId ?? "" },
    skip: !effectiveOrgId,
  });
  const workflows = useMemo(
    () => workflowsQuery.data?.workflows ?? [],
    [workflowsQuery.data]
  );

  const [createWorkflow, createState] = useMutation(CREATE_WORKFLOW);
  const [updateWorkflow, updateState] = useMutation(UPDATE_WORKFLOW);
  const [deleteWorkflow, deleteState] = useMutation(DELETE_WORKFLOW);

  const [form, setForm] = useState<FormState>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  function closeForm() {
    setForm(null);
    setActionError(null);
  }

  async function handleSubmit(values: WorkflowFormValues) {
    setActionError(null);
    try {
      if (form?.mode === "create" && effectiveOrgId) {
        await createWorkflow({
          variables: {
            object: {
              org_id: effectiveOrgId,
              name: values.name,
              description: values.description,
              status: values.status,
            },
          },
        });
      } else if (form?.mode === "edit") {
        await updateWorkflow({
          variables: {
            id: form.workflow.id,
            set: {
              name: values.name,
              description: values.description,
              status: values.status,
            },
          },
        });
      }
      closeForm();
      await workflowsQuery.refetch();
    } catch (err) {
      console.error("Dashboard action failed:", err);
      setActionError("This action couldn't be completed. Please try again.");
    }
  }

  async function handleArchive(workflow: Workflow) {
    if (!canEdit) return;
      const next: WorkflowStatus =
        workflow.status === "archived" ? "active" : "archived";
    setActionError(null);
    try {
      await updateWorkflow({
        variables: { id: workflow.id, set: { status: next } },
      });
      await workflowsQuery.refetch();
    } catch (err) {
      console.error("Dashboard action failed:", err);
      setActionError("This action couldn't be completed. Please try again.");
    }
  }

  async function handleDelete(workflow: Workflow) {
    if (!canEdit) return;
    if (
      !window.confirm(`Delete workflow "${workflow.name}"? This cannot be undone.`)
    ) {
      return;
    }
    setActionError(null);
    try {
      await deleteWorkflow({ variables: { id: workflow.id } });
      await workflowsQuery.refetch();
    } catch (err) {
      console.error("Dashboard action failed:", err);
      setActionError("This action couldn't be completed. Please try again.");
    }
  }

  if (authLoading || !isAuthenticated) {
    return (
      <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Loading…
      </div>
    );
  }

  const email = user?.email ?? initialEmail;

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Signed in as {email || initialId}
          </p>
        </div>
        <SignOutButton />
      </div>

      {organizations.length > 1 ? (
        <div className="mt-6 flex items-center gap-3">
          <label
            htmlFor="org-select"
            className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
          >
            Organization
          </label>
          <select
            id="org-select"
            value={effectiveOrgId ?? ""}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-900 shadow-sm outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-zinc-100"
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {selectedOrg || workflows.length > 0 ? (
        <div className="mt-4">
          <h2 className="text-lg font-semibold text-zinc-800 dark:text-zinc-100">
            {selectedOrg?.name ?? "Organization"}
          </h2>
          <WorkflowSummary
            total={workflows.length}
            active={workflows.filter((w) => w.status === "active").length}
            archived={workflows.filter((w) => w.status === "archived").length}
            organization={selectedOrg?.name ?? null}
            role={role}
          />
        </div>
      ) : null}

      {orgQuery.error ? (
        <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
          Unable to load organization information. Please try again.
        </p>
      ) : null}

      {actionError ? (
        <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
          {actionError}
        </p>
      ) : null}

      <div className="mt-6 flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Workflows
        </h3>
        {canEdit ? (
          <button
            type="button"
            onClick={() => setForm({ mode: "create" })}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
          >
            New workflow
          </button>
        ) : (
          <span className="text-xs text-zinc-400">
            Read-only (viewer)
          </span>
        )}
      </div>

      <div className="mt-3">
        {orgQuery.loading ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading…</p>
        ) : organizations.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            You are not a member of any organization yet.
          </p>
        ) : workflowsQuery.loading ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading…</p>
        ) : workflows.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            No workflows in this organization yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900">
            {workflows.map((wf) => (
              <li
                key={wf.id}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                      {wf.name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                        STATUS_STYLES[wf.status]
                      }`}
                    >
                      {wf.status}
                    </span>
                  </div>
                  {wf.description ? (
                    <p className="mt-1 truncate text-sm text-zinc-500 dark:text-zinc-400">
                      {wf.description}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-zinc-400">
                    Created {formatDate(wf.created_at)} · Updated{" "}
                    {formatDate(wf.updated_at)}
                  </p>
                </div>

                {canEdit ? (
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setForm({ mode: "edit", workflow: wf })
                      }
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchive(wf)}
                      disabled={deleteState.loading || updateState.loading}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
                    >
                      {wf.status === "archived" ? "Unarchive" : "Archive"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(wf)}
                      disabled={deleteState.loading || updateState.loading}
                      className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-60 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {form ? (
        <WorkflowForm
          mode={form.mode}
          initial={
            form.mode === "edit"
              ? {
                  name: form.workflow.name,
                  description: form.workflow.description ?? "",
                  status: form.workflow.status,
                }
              : { name: "", description: "", status: "active" }
          }
          onSubmit={handleSubmit}
          onCancel={closeForm}
          submitting={createState.loading || updateState.loading}
          error={actionError}
        />
      ) : null}
    </main>
  );
}
