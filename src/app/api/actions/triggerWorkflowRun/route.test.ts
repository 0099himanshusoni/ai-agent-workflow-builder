import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST as triggerPost } from "@/app/api/actions/triggerWorkflowRun/route";
import { POST as approvePost } from "@/app/api/actions/approveStep/route";
import { runWorkflow, approveAndContinue } from "@/lib/engine/executor";
import { getNhostServerClient } from "@/lib/nhost/server";
import { HttpError } from "@/lib/engine/errors";

vi.mock("@/lib/hasura/admin", () => ({
  hasAdminAccess: () => true,
  hasuraAdminRequest: vi.fn(),
}));
vi.mock("@/lib/nhost/server", () => ({
  getNhostServerClient: vi.fn(),
}));
vi.mock("@/lib/engine/executor", () => ({
  runWorkflow: vi.fn(),
  approveAndContinue: vi.fn(),
}));

const runWorkflowMock = vi.mocked(runWorkflow);
const approveAndContinueMock = vi.mocked(approveAndContinue);
const clientMock = vi.mocked(getNhostServerClient);

const TRIGGER_URL = "http://localhost/api/actions/triggerWorkflowRun";
const APPROVE_URL = "http://localhost/api/actions/approveStep";

async function call(url: string, body: unknown) {
  return POST_DISPATCH(url, body);
}

function POST_DISPATCH(url: string, body: unknown) {
  const handler = url === APPROVE_URL ? approvePost : triggerPost;
  return handler(
    new Request(url, { method: "POST", body: JSON.stringify(body) })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("triggerWorkflowRun webhook", () => {
  it("returns the run result for an authenticated action request", async () => {
    runWorkflowMock.mockResolvedValue({ workflow_run_id: "r1", status: "completed" });
    const res = await call(TRIGGER_URL, {
      input: { workflow_id: "wf1" },
      session_variables: { "x-hasura-user-id": "user1" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ workflow_run_id: "r1", status: "completed" });
  });

  it("rejects when no user can be resolved", async () => {
    clientMock.mockResolvedValue({
      auth: { getUserSession: async () => ({ user: null }) },
    } as never);
    const res = await call(TRIGGER_URL, { input: { workflow_id: "wf1" } });
    expect(res.status).toBe(401);
  });

  it("maps engine authorization errors to HTTP status", async () => {
    runWorkflowMock.mockRejectedValue(new HttpError(403, "no permission"));
    const res = await call(TRIGGER_URL, {
      input: { workflow_id: "wf1" },
      session_variables: { "x-hasura-user-id": "user1" },
    });
    expect(res.status).toBe(403);
  });

  it("rejects a missing workflow_id", async () => {
    const res = await call(TRIGGER_URL, { input: {} });
    expect(res.status).toBe(400);
  });
});

describe("approveStep webhook", () => {
  it("returns the resumed run result for an authorized approver", async () => {
    approveAndContinueMock.mockResolvedValue({
      workflow_run_id: "r1",
      status: "completed",
    });
    const res = await call(APPROVE_URL, {
      input: { workflow_run_id: "r1", step_run_id: "sr1" },
      session_variables: { "x-hasura-user-id": "owner1" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ workflow_run_id: "r1", status: "completed" });
  });

  it("rejects when no user can be resolved", async () => {
    clientMock.mockResolvedValue({
      auth: { getUserSession: async () => ({ user: null }) },
    } as never);
    const res = await call(APPROVE_URL, {
      input: { workflow_run_id: "r1", step_run_id: "sr1" },
    });
    expect(res.status).toBe(401);
  });

  it("maps engine errors to HTTP status", async () => {
    approveAndContinueMock.mockRejectedValue(new HttpError(409, "already approved"));
    const res = await call(APPROVE_URL, {
      input: { workflow_run_id: "r1", step_run_id: "sr1" },
      session_variables: { "x-hasura-user-id": "owner1" },
    });
    expect(res.status).toBe(409);
  });

  it("rejects missing arguments", async () => {
    const res = await call(APPROVE_URL, { input: { workflow_run_id: "r1" } });
    expect(res.status).toBe(400);
  });
});
