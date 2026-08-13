import { describe, it, expect, vi, beforeEach } from "vitest";
import { runWorkflow, approveAndContinue, runWorkflowByWebhook } from "@/lib/engine/executor";
import { hasuraAdminRequest } from "@/lib/hasura/admin";
import type { WorkflowStepRow } from "@/lib/engine/types";

vi.mock("@/lib/hasura/admin", () => ({
  hasuraAdminRequest: vi.fn(),
  hasAdminAccess: () => true,
}));

const mockQuery = vi.mocked(hasuraAdminRequest);

interface State {
  workflows: Record<string, { id: string; org_id: string; status: string }>;
  members: Array<{ org_id: string; user_id: string; role: string }>;
  orgs: Record<string, { usage_calls_allowed: number; usage_calls_used: number }>;
  steps: WorkflowStepRow[];
  runs: Record<string, Record<string, unknown>>;
  stepRuns: Record<string, Record<string, unknown>>;
  results: unknown[];
  seq: number;
}

function createState(): State {
  return {
    workflows: {
      wf1: { id: "wf1", org_id: "org1", status: "active" },
    },
    members: [{ org_id: "org1", user_id: "user1", role: "owner" }],
    orgs: { org1: { usage_calls_allowed: 0, usage_calls_used: 0 } },
    steps: [],
    runs: {},
    stepRuns: {},
    results: [],
    seq: 0,
  };
}

function makeResponder(state: State) {
  return async (query: string, variables: Record<string, unknown>) => {
    const m = query.match(/(?:query|mutation|subscription)\s+(\w+)/);
    const op = m?.[1] ?? "";
    const runOf = (id: string) => state.runs[id];
    const stepRunOf = (id: string) => state.stepRuns[id];
    const stepOf = (id: string) => state.steps.find((s) => s.id === id);

    switch (op) {
      case "Workflow":
      case "WorkflowById":
        return { workflows_by_pk: state.workflows[variables.id as string] ?? null };
      case "Membership":
        return {
          org_members: state.members.filter(
            (mem) => mem.org_id === variables.org && mem.user_id === variables.uid
          ),
        };
      case "OrgQuota":
        return { organizations_by_pk: state.orgs[variables.org as string] ?? null };
      case "ReserveQuota": {
        const org = state.orgs[variables.org as string];
        if (org && org.usage_calls_used < (variables.limit as number)) {
          org.usage_calls_used += 1;
          return { update_organizations: { affected_rows: 1 } };
        }
        return { update_organizations: { affected_rows: 0 } };
      }
      case "CreateRun": {
        const id = `run_${++state.seq}`;
        state.runs[id] = { id, workflow_id: variables.workflowId, status: "pending" };
        return { insert_workflow_runs_one: { id } };
      }
      case "SetRun": {
        const r = runOf(variables.id as string);
        if (r) Object.assign(r, variables.set);
        return { update_workflow_runs_by_pk: { id: variables.id } };
      }
      case "RunById":
        return { workflow_runs_by_pk: runOf(variables.id as string) ?? null };
      case "StepRunById":
        return { step_runs_by_pk: stepRunOf(variables.id as string) ?? null };
      case "StepById":
        return { workflow_steps_by_pk: stepOf(variables.id as string) ?? null };
      case "LoadSteps":
        return {
          workflow_steps: state.steps
            .filter((s) => s.workflow_id === variables.workflowId)
            .sort((a, b) => a.position - b.position),
        };
      case "WriteResult":
        state.results.push(variables.payload);
        return { insert_workflow_results_one: { id: "res_1" } };
      case "CreateStep": {
        const id = `steprun_${++state.seq}`;
        state.stepRuns[id] = {
          id,
          workflow_run_id: variables.runId,
          workflow_step_id: variables.stepId,
          status: variables.status,
          input: variables.input,
        };
        return { insert_step_runs_one: { id } };
      }
      case "SetStep": {
        const sr = stepRunOf(variables.id as string);
        if (sr) Object.assign(sr, variables.set);
        return { update_step_runs_by_pk: { id: variables.id } };
      }
      case "ClaimApproval": {
        const sr = stepRunOf(variables.id as string);
        if (sr && sr.status === "paused" && !sr.approved_by) {
          Object.assign(sr, {
            status: "completed",
            approved_by: variables.uid,
            approved_at: "2020-01-01T00:00:00Z",
            output: { approved: true },
          });
          return { update_step_runs: { affected_rows: 1 } };
        }
        return { update_step_runs: { affected_rows: 0 } };
      }
      case "ResumeRun": {
        const r = runOf(variables.id as string);
        if (r && r.status === "paused") {
          Object.assign(r, { status: "running" });
          return { update_workflow_runs: { affected_rows: 1 } };
        }
        return { update_workflow_runs: { affected_rows: 0 } };
      }
      case "PriorOutput": {
        const matched = Object.values(state.stepRuns)
          .filter((sr) => sr.workflow_run_id === variables.runId)
          .filter(
            (sr) =>
              (stepOf(sr.workflow_step_id as string)?.position ?? -1) <
              (variables.pos as number)
          )
          .sort(
            (a, b) =>
              (stepOf(b.workflow_step_id as string)?.position ?? 0) -
              (stepOf(a.workflow_step_id as string)?.position ?? 0)
          );
        return { step_runs: matched.slice(0, 1).map((sr) => ({ output: sr.output })) };
      }
      default:
        throw new Error(`Unhandled query in mock: ${op} :: ${query}`);
    }
  };
}

function step(
  id: string,
  type: WorkflowStepRow["type"],
  position: number,
  config: Record<string, unknown> = {}
): WorkflowStepRow {
  return { id, workflow_id: "wf1", name: id, type, position, config };
}

let state: State;

beforeEach(() => {
  state = createState();
  mockQuery.mockImplementation(makeResponder(state));
  delete process.env.WORKFLOW_LLM_API_KEY;
  delete process.env.WORKFLOW_LLM_PROVIDER;
  delete process.env.WORKFLOW_NOTIFY_SLACK_WEBHOOK;
  vi.unstubAllGlobals();
});

describe("authorization", () => {
  it("rejects a viewer", async () => {
    state.members[0].role = "viewer";
    await expect(runWorkflow("user1", "wf1")).rejects.toMatchObject({ status: 403 });
  });
  it("rejects a user from another organization", async () => {
    state.members = [];
    await expect(runWorkflow("stranger", "wf1")).rejects.toMatchObject({ status: 403 });
  });
  it("rejects a missing workflow", async () => {
    await expect(runWorkflow("user1", "nope")).rejects.toMatchObject({ status: 404 });
  });
});

describe("quota", () => {
  it("rejects when exhausted (no run created)", async () => {
    state.orgs.org1 = { usage_calls_allowed: 1, usage_calls_used: 1 };
    await expect(runWorkflow("user1", "wf1")).rejects.toMatchObject({ status: 429 });
    expect(Object.keys(state.runs)).toHaveLength(0);
  });
  it("allows when unlimited (allowed=0)", async () => {
    state.steps = [step("s1", "http_request", 0, { url: "https://x.test" })];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "{}" })
    );
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
  });
});

describe("happy path", () => {
  it("executes steps in position order and completes", async () => {
    state.steps = [
      step("s1", "http_request", 0, { url: "https://a.test" }),
      step("s2", "llm_call", 1, { prompt: "hi" }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "{}" })
    );
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
    const ids = Object.keys(state.runs);
    expect(ids).toHaveLength(1);
    expect(state.runs[ids[0]].status).toBe("completed");
    const runStepIds = Object.values(state.stepRuns).map((s) => s.workflow_step_id);
    expect(runStepIds).toEqual(["s1", "s2"]);
    expect(
      Object.values(state.stepRuns).every((s) => s.status === "completed")
    ).toBe(true);
  });
  it("stores llm stub output when no API key is configured", async () => {
    state.steps = [step("s1", "llm_call", 0, { prompt: "hi" })];
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
    const sr = Object.values(state.stepRuns)[0];
    expect((sr.output as Record<string, unknown>).stub).toBe(true);
  });
});

describe("retries", () => {
  it("retries external http calls and persists attempt count", async () => {
    state.steps = [step("s1", "http_request", 0, { url: "https://a.test" })];
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("net 1"))
      .mockRejectedValueOnce(new Error("net 2"))
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => '{"ok":true}' });
    vi.stubGlobal("fetch", fetchMock);
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sr = Object.values(state.stepRuns)[0];
    expect(sr.attempt_count).toBe(3);
  });
});

describe("failure handling", () => {
  it("fails the run on a permanent step error", async () => {
    state.steps = [step("s1", "http_request", 0, { url: "not-a-url" })];
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("failed");
    const sr = Object.values(state.stepRuns)[0];
    expect(sr.status).toBe("failed");
    expect(typeof sr.error).toBe("string");
  });
});

describe("approval_gate + resume", () => {
  function approvalWorkflow() {
    state.steps = [
      step("s1", "http_request", 0, { url: "https://a.test" }),
      step("s2", "approval_gate", 1),
      step("s3", "llm_call", 2, { prompt: "after" }),
    ];
  }

  it("pauses at the gate, then resumes and completes after approval", async () => {
    approvalWorkflow();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "{}" })
    );
    const first = await runWorkflow("user1", "wf1");
    expect(first.status).toBe("paused");
    const gate = Object.values(state.stepRuns).find(
      (s) => s.workflow_step_id === "s2"
    );
    expect(gate?.status).toBe("paused");

    const second = await approveAndContinue("user1", first.workflow_run_id, gate!.id);
    expect(second.status).toBe("completed");
    const run = state.runs[first.workflow_run_id];
    expect(run.status).toBe("completed");
    expect(gate?.status).toBe("completed");
    expect(gate?.approved_by).toBe("user1");
    const s3 = Object.values(state.stepRuns).find((s) => s.workflow_step_id === "s3");
    expect(s3?.status).toBe("completed");
  });

  it("does not execute the continuation twice (duplicate approval)", async () => {
    approvalWorkflow();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "{}" })
    );
    const first = await runWorkflow("user1", "wf1");
    const gate = Object.values(state.stepRuns).find((s) => s.workflow_step_id === "s2")!;
    await approveAndContinue("user1", first.workflow_run_id, gate.id);
    // second approval: gate no longer paused -> rejected, no re-execution
    await expect(
      approveAndContinue("user1", first.workflow_run_id, gate.id)
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rejects approval for a viewer", async () => {
    state.members = [{ org_id: "org1", user_id: "user1", role: "viewer" }];
    state.runs["rX"] = { id: "rX", workflow_id: "wf1", status: "paused" };
    state.stepRuns["srX"] = {
      id: "srX",
      workflow_run_id: "rX",
      workflow_step_id: "gX",
      status: "paused",
      approved_by: null,
    };
    state.steps.push(step("gX", "approval_gate", 0));
    await expect(approveAndContinue("user1", "rX", "srX")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("rejects approval of a non-paused run", async () => {
    state.runs["rX"] = { id: "rX", workflow_id: "wf1", status: "completed" };
    state.stepRuns["srX"] = {
      id: "srX",
      workflow_run_id: "rX",
      workflow_step_id: "gX",
      status: "completed",
      approved_by: null,
    };
    state.steps.push(step("gX", "approval_gate", 0));
    await expect(approveAndContinue("user1", "rX", "srX")).rejects.toMatchObject({
      status: 400,
    });
  });

  it("rejects cross-organization approval", async () => {
    state.members = [];
    state.runs["rX"] = { id: "rX", workflow_id: "wf1", status: "paused" };
    state.stepRuns["srX"] = {
      id: "srX",
      workflow_run_id: "rX",
      workflow_step_id: "gX",
      status: "paused",
      approved_by: null,
    };
    state.steps.push(step("gX", "approval_gate", 0));
    await expect(approveAndContinue("stranger", "rX", "srX")).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("conditional_branch", () => {
  it("skips remaining steps when condition is false", async () => {
    state.steps = [
      step("s1", "http_request", 0, { url: "https://a.test" }),
      step("s2", "conditional_branch", 1, { operator: "equals", value: "go", path: "body.value" }),
      step("s3", "llm_call", 2, { prompt: "x" }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ value: "stop" }) })
    );
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
    const s3 = Object.values(state.stepRuns).find((s) => s.workflow_step_id === "s3");
    expect(s3?.status).toBe("skipped");
  });
  it("continues when condition is true", async () => {
    state.steps = [
      step("s1", "http_request", 0, { url: "https://a.test" }),
      step("s2", "conditional_branch", 1, { operator: "equals", value: "go", path: "body.value" }),
      step("s3", "llm_call", 2, { prompt: "x" }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ value: "go" }) })
    );
    const res = await runWorkflow("user1", "wf1");

    expect(res.status).toBe("completed");
    const s3 = Object.values(state.stepRuns).find((s) => s.workflow_step_id === "s3");
    expect(s3?.status).toBe("completed");
  });
});

describe("privileged steps", () => {
  it("blocks db_write for editor", async () => {
    state.members[0].role = "editor";
    state.steps = [step("s1", "db_write", 0, { note: "x" })];
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("failed");
    const sr = Object.values(state.stepRuns)[0];
    expect(sr.status).toBe("failed");
    expect(state.results).toHaveLength(0);
  });
  it("allows db_write for owner and writes results", async () => {
    state.steps = [step("s1", "db_write", 0, { note: "keep" })];
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
    expect(state.results).toHaveLength(1);
  });
});

describe("notify", () => {
  it("records intent only when no webhook configured (foundation mode)", async () => {
    state.steps = [step("s1", "notify", 0, { channel: "slack", message: "hi" })];
    const res = await runWorkflow("user1", "wf1");
    expect(res.status).toBe("completed");
    const sr = Object.values(state.stepRuns)[0];
    expect((sr.output as Record<string, unknown>).delivered).toBe(false);
  });
});

describe("webhook trigger (non-manual) execution path", () => {
  it("runs the workflow via the webhook engine entry and consumes quota", async () => {
    state.orgs.org1 = { usage_calls_allowed: 5, usage_calls_used: 0 };
    state.steps = [
      step("s1", "http_request", 0, { url: "https://a.test" }),
      step("s2", "llm_call", 1, { prompt: "hi" }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "{}" })
    );
    const res = await runWorkflowByWebhook("wf1");
    expect(res.status).toBe("completed");
    expect(state.orgs.org1.usage_calls_used).toBe(1);
  });
});
