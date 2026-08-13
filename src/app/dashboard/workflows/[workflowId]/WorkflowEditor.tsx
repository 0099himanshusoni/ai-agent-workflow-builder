"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useMutation } from "@apollo/client/react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  type Edge,
  type NodeTypes,
  type OnConnect,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useAuth } from "@/lib/auth/auth-context";
import {
  MY_ORGANIZATIONS,
  UPDATE_WORKFLOW,
  type MembershipRole,
} from "@/lib/graphql/dashboard";
import {
  GET_WORKFLOW,
  GET_WORKFLOW_STEPS,
  CREATE_WORKFLOW_STEP,
  UPDATE_WORKFLOW_STEP,
  DELETE_WORKFLOW_STEP,
  type StepType,
  type Workflow,
  type WorkflowStep,
} from "@/lib/graphql/workflowEditor";
import { StepNode, type StepNodeType } from "@/components/workflow/StepNode";
import { StepConfigPanel } from "@/components/workflow/StepConfigPanel";
import { AddStepForm } from "@/components/workflow/AddStepForm";
import {
  GET_WORKFLOW_TRIGGERS,
  CREATE_WORKFLOW_TRIGGER,
  UPDATE_WORKFLOW_TRIGGER,
  DELETE_WORKFLOW_TRIGGER,
  type TriggerType,
  type WorkflowTrigger,
} from "@/lib/graphql/triggers";
import { TriggerPanel } from "@/components/workflow/TriggerPanel";
import { LiveRunPanel } from "@/components/workflow/LiveRunPanel";
import { RUN_WORKFLOW } from "@/lib/graphql/execution";

const ROW_GAP = 120;
const REINDEX_OFFSET = 1_000_000;

const nodeTypes: NodeTypes = { step: StepNode };

type SaveState = "idle" | "saving" | "saved" | "error";

function extractError(error: unknown): string {
  const e = error as {
    graphQLErrors?: Array<{ message?: string }>;
    message?: string;
  };
  if (e?.graphQLErrors && e.graphQLErrors.length > 0) {
    return e.graphQLErrors.map((g) => g.message ?? "Error").join("; ");
  }
  return e?.message ?? "The operation failed. Please try again.";
}

function orderChanged(current: string[], next: string[]): boolean {
  return (
    current.length !== next.length || current.some((id, i) => id !== next[i])
  );
}

export function WorkflowEditor({ workflowId }: { workflowId: string }) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const workflowQuery = useQuery<{ workflows_by_pk: Workflow | null }>(
    GET_WORKFLOW,
    { variables: { id: workflowId } }
  );
  const stepsQuery = useQuery<{ workflow_steps: WorkflowStep[] }>(
    GET_WORKFLOW_STEPS,
    { variables: { workflowId } }
  );
  const orgsQuery = useQuery<{
    organizations: {
      id: string;
      org_members: { role: MembershipRole }[];
    }[];
  }>(MY_ORGANIZATIONS);

  const [createStep, createState] = useMutation(CREATE_WORKFLOW_STEP);
  const [updateStep, updateState] = useMutation(UPDATE_WORKFLOW_STEP);
  const [deleteStep, deleteState] = useMutation(DELETE_WORKFLOW_STEP);
  const [archiveWorkflow, archiveState] = useMutation(UPDATE_WORKFLOW);
  const [createTrigger, createTriggerState] = useMutation(
    CREATE_WORKFLOW_TRIGGER
  );
  const [updateTrigger, updateTriggerState] = useMutation(
    UPDATE_WORKFLOW_TRIGGER
  );
  const [deleteTrigger, deleteTriggerState] = useMutation(
    DELETE_WORKFLOW_TRIGGER
  );
  const [triggerRun, triggerRunState] = useMutation(RUN_WORKFLOW);

  const [nodes, setNodes, onNodesChange] = useNodesState<StepNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showTriggers, setShowTriggers] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  const workflow = workflowQuery.data?.workflows_by_pk ?? null;
  const steps = useMemo(
    () => stepsQuery.data?.workflow_steps ?? [],
    [stepsQuery.data]
  );
  const triggersQuery = useQuery<{ workflow_triggers: WorkflowTrigger[] }>(
    GET_WORKFLOW_TRIGGERS,
    { variables: { workflowId } }
  );
  const triggers = useMemo(
    () => triggersQuery.data?.workflow_triggers ?? [],
    [triggersQuery.data]
  );
  const triggerSaving =
    createTriggerState.loading ||
    updateTriggerState.loading ||
    deleteTriggerState.loading;

  const role: MembershipRole | null = useMemo(() => {
    if (!workflow) return null;
    const org = orgsQuery.data?.organizations.find(
      (o) => o.id === workflow.org_id
    );
    return org?.org_members?.[0]?.role ?? null;
  }, [workflow, orgsQuery.data]);
  const canEdit = role === "owner" || role === "editor";

  useEffect(() => {
    const ns: StepNodeType[] = steps.map((s) => ({
      id: s.id,
      type: "step",
      position: { x: 0, y: s.position * ROW_GAP },
      data: { label: s.name, stepType: s.type, order: s.position },
    }));
    setNodes(ns);
  }, [steps, setNodes]);

  const onConnect: OnConnect = (connection) =>
    setEdges((eds) => addEdge(connection, eds));

  const selectedStep = steps.find((s) => s.id === selectedId) ?? null;

  async function refetchAll() {
    await stepsQuery.refetch();
    await workflowQuery.refetch();
  }

  async function handleAdd(values: { name: string; type: StepType }) {
    if (!workflow) return;
    setSaveState("saving");
    setActionError(null);
    try {
      const maxPos = steps.reduce((m, s) => Math.max(m, s.position), -1);
      const nextPos = maxPos + 1;
      await createStep({
        variables: {
          object: {
            workflow_id: workflowId,
            name: values.name,
            type: values.type,
            position: nextPos,
            config: {},
          },
        },
      });
      setShowAdd(false);
      await refetchAll();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleSaveStep(values: {
    name: string;
    type: StepType;
    config: Record<string, unknown>;
  }) {
    if (!selectedId) return;
    setSaveState("saving");
    setActionError(null);
    try {
      await updateStep({
        variables: {
          id: selectedId,
          set: {
            name: values.name,
            type: values.type,
            config: values.config,
          },
        },
      });
      await refetchAll();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleDeleteStep() {
    if (!selectedId) return;
    if (!window.confirm("Delete this step? This cannot be undone.")) return;
    setSaveState("saving");
    setActionError(null);
    try {
      await deleteStep({ variables: { id: selectedId } });
      setSelectedId(null);
      await refetchAll();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleArchive() {
    if (!workflow) return;
    setSaveState("saving");
    setActionError(null);
    try {
      const next = workflow.status === "archived" ? "active" : "archived";
      await archiveWorkflow({
        variables: { id: workflow.id, set: { status: next } },
      });
      await workflowQuery.refetch();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleAddTrigger(values: {
    type: TriggerType;
    config: Record<string, unknown>;
    enabled: boolean;
  }) {
    if (!workflow) return;
    if (values.type === "manual" && triggers.some((t) => t.type === "manual")) {
      setActionError("This workflow already has a manual trigger.");
      setSaveState("error");
      return;
    }
    setSaveState("saving");
    setActionError(null);
    try {
      await createTrigger({
        variables: {
          object: {
            workflow_id: workflowId,
            type: values.type,
            config: values.config,
            enabled: values.enabled,
          },
        },
      });
      await triggersQuery.refetch();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleEditTrigger(
    id: string,
    values: {
      type: TriggerType;
      config: Record<string, unknown>;
      enabled: boolean;
    }
  ) {
    setSaveState("saving");
    setActionError(null);
    try {
      await updateTrigger({
        variables: {
          id,
          set: {
            type: values.type,
            config: values.config,
            enabled: values.enabled,
          },
        },
      });
      await triggersQuery.refetch();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleDeleteTrigger(id: string) {
    setSaveState("saving");
    setActionError(null);
    try {
      await deleteTrigger({ variables: { id } });
      await triggersQuery.refetch();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  async function handleRun() {
    if (!workflow) return;
    setRunMessage(null);
    setActionError(null);
    try {
      const res = await triggerRun({
        variables: { workflowId: workflow.id },
      });
      const data = (
        res.data as
          | { triggerWorkflowRun?: { workflow_run_id?: string; status?: string } }
          | undefined
      )?.triggerWorkflowRun;
      if (data?.workflow_run_id) {
        setActiveRunId(data.workflow_run_id);
      }
      setRunMessage(
        `Run ${data?.status ?? "started"}` +
          (data?.workflow_run_id ? ` (${data.workflow_run_id})` : "")
      );
    } catch (err) {
      setActionError(extractError(err));
    }
  }

  // Reordering: persist a clean, unique 0..N-1 position sequence without
  // transiently violating UNIQUE(workflow_id, position). We first move every
  // row to a high offset (freeing 0..N-1), then assign the final values.
  async function handleNodeDragStop() {
    if (!canEdit) return;
    const ordered = [...nodes].sort((a, b) => a.position.y - b.position.y);
    const current = [...steps]
      .sort((a, b) => a.position - b.position)
      .map((s) => s.id);
    const next = ordered.map((n) => n.id);
    if (!orderChanged(current, next)) return;

    setSaveState("saving");
    setActionError(null);
    try {
      for (let i = 0; i < next.length; i++) {
        await updateStep({
          variables: { id: next[i], set: { position: i + REINDEX_OFFSET } },
        });
      }
      for (let i = 0; i < next.length; i++) {
        await updateStep({ variables: { id: next[i], set: { position: i } } });
      }
      await refetchAll();
      setSaveState("saved");
    } catch (err) {
      setActionError(extractError(err));
      setSaveState("error");
    }
  }

  if (authLoading) {
    return (
      <Centered>Loading…</Centered>
    );
  }
  if (!isAuthenticated) return null;

  if (workflowQuery.loading) {
    return <Centered>Loading workflow…</Centered>;
  }
  if (!workflow) {
    return (
      <Centered>
        Workflow not found or you don&apos;t have access.{" "}
        <Link href="/dashboard" className="text-indigo-600 hover:underline">
          Back to dashboard
        </Link>
      </Centered>
    );
  }

  return (
    <ReactFlowProvider>
      <div className="flex h-screen flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-neutral-800">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/dashboard"
              className="shrink-0 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              ← Dashboard
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {workflow.name}
              </h1>
              <p className="text-xs capitalize text-zinc-400">
                status: {workflow.status}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {saveState === "saving" && (
              <span className="text-xs text-zinc-400">Saving…</span>
            )}
            {saveState === "saved" && (
              <span className="text-xs text-green-600 dark:text-green-400">
                Saved
              </span>
            )}
            {saveState === "error" && (
              <span className="text-xs text-red-600 dark:text-red-400">
                Error
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setShowTriggers(true);
              }}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
            >
              Triggers ({triggers.length})
            </button>
            {canEdit ? (
              <button
                type="button"
                onClick={handleRun}
                disabled={triggerRunState.loading}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
              >
                {triggerRunState.loading ? "Running…" : "Run"}
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                onClick={handleArchive}
                disabled={archiveState.loading}
                className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
              >
                {workflow.status === "archived" ? "Unarchive" : "Archive"}
              </button>
            ) : (
              <span className="text-xs text-zinc-400">Read-only (viewer)</span>
            )}
          </div>
        </header>

        {actionError ? (
          <div className="bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {actionError}
          </div>
        ) : null}

        {runMessage ? (
          <div className="bg-green-50 px-4 py-2 text-sm text-green-700 dark:bg-green-900/30 dark:text-green-300">
            {runMessage}
          </div>
        ) : null}

        <div className="relative flex flex-1 overflow-hidden">
          <div className="relative flex-1">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeDragStop={handleNodeDragStop}
              onNodeClick={(_, node) => setSelectedId(node.id)}
              onPaneClick={() => setSelectedId(null)}
              nodeTypes={nodeTypes}
              nodesDraggable={canEdit}
              nodesConnectable={canEdit}
              elementsSelectable
              fitView
              proOptions={{ hideAttribution: true }}
            >
              <Background />
              <Controls />
              <MiniMap pannable zoomable />
            </ReactFlow>

            <div className="absolute left-3 top-3 z-10">
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setShowAdd(true);
                  }}
                  className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                >
                  + Add step
                </button>
              ) : (
                <span className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs text-zinc-500 dark:bg-neutral-800 dark:text-zinc-400">
                  Read-only canvas
                </span>
              )}
            </div>

            {steps.length === 0 ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <p className="text-sm text-zinc-400">
                  No steps yet.{" "}
                  {canEdit ? "Add your first step to get started." : ""}
                </p>
              </div>
            ) : null}
          </div>

          {selectedStep ? (
            <aside className="absolute inset-y-0 right-0 z-20 w-full max-w-sm border-l border-zinc-200 bg-white dark:border-neutral-800 md:static md:w-96">
              <StepConfigPanel
                key={selectedStep.id}
                step={selectedStep}
                canEdit={canEdit}
                saving={updateState.loading || deleteState.loading}
                error={actionError}
                onSave={handleSaveStep}
                onDelete={handleDeleteStep}
                onClose={() => setSelectedId(null)}
              />
            </aside>
          ) : null}

          {showTriggers ? (
            <aside className="absolute inset-y-0 left-0 z-20 w-full max-w-sm border-r border-zinc-200 bg-white dark:border-neutral-800 md:w-96">
              <TriggerPanel
                triggers={triggers}
                canEdit={canEdit}
                saving={triggerSaving}
                error={actionError}
                onAdd={handleAddTrigger}
                onEdit={handleEditTrigger}
                onDelete={handleDeleteTrigger}
                onClose={() => setShowTriggers(false)}
              />
            </aside>
          ) : null}

          {activeRunId ? (
            <aside className="absolute inset-y-0 right-0 z-30 w-full max-w-md border-l border-zinc-200 bg-white dark:border-neutral-800">
              <LiveRunPanel
                runId={activeRunId}
                canApprove={canEdit}
                onClose={() => setActiveRunId(null)}
              />
            </aside>
          ) : null}
        </div>
      </div>

      {showAdd ? (
        <AddStepForm
          canEdit={canEdit}
          saving={createState.loading}
          error={actionError}
          onAdd={handleAdd}
          onCancel={() => {
            setShowAdd(false);
            setActionError(null);
          }}
        />
      ) : null}
    </ReactFlowProvider>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-screen items-center justify-center px-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
      {children}
    </div>
  );
}
