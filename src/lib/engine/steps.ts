import { hasuraAdminRequest } from "@/lib/hasura/admin";
import type { StepResult } from "@/lib/engine/types";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asString(v: unknown, fallback = ""): string {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") return v;
  return String(v);
}

async function withRetry<T>(
  maxAttempts: number,
  fn: () => Promise<T>
): Promise<{ value: T; attempts: number }> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return { value: await fn(), attempts: attempt };
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) await delay(300 * attempt);
    }
  }
  throw lastErr;
}

/* ------------------------------------------------------------------ */
/* llm_call                                                           */
/* ------------------------------------------------------------------ */

export interface LlmConfig {
  provider?: "groq" | "openrouter" | "gemini";
  model?: string;
  prompt?: string;
  temperature?: number;
  max_tokens?: number;
}

const LLM_PROVIDERS = new Set(["groq", "openrouter", "gemini"]);

export async function executeLlmCall(
  config: Record<string, unknown>,
  prevOutput: unknown
): Promise<StepResult> {
  const cfg = config as LlmConfig;
  const provider = cfg.provider ?? (process.env.WORKFLOW_LLM_PROVIDER as LlmConfig["provider"]);
  const apiKey = process.env.WORKFLOW_LLM_API_KEY;
  const model =
    cfg.model ?? process.env.WORKFLOW_LLM_MODEL ?? "llama-3.1-8b-instant";
  const prompt = asString(cfg.prompt);

  const context = prevOutput === null || prevOutput === undefined
    ? ""
    : `\n\nContext from previous step:\n${typeof prevOutput === "string" ? prevOutput : JSON.stringify(prevOutput, null, 2)}`;

  // Explicitly disclosed stub mode: no provider/key available.
  if (!apiKey || !provider || !LLM_PROVIDERS.has(provider)) {
    await delay(800);
    return {
      output: {
        stub: true,
        provider: provider ?? null,
        model,
        text: `STUB LLM RESPONSE — no real provider configured. Prompt: ${prompt}${context}`,
        note: "Stub mode: WORKFLOW_LLM_API_KEY / WORKFLOW_LLM_PROVIDER are not set. No external LLM was called.",
      },
      error: null,
    };
  }

  try {
    const { value, attempts } = await withRetry(3, async () => {
      if (provider === "gemini") {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: prompt + context }],
              },
            ],
          }),
        });
        if (!res.ok) {
          throw new Error(`Gemini HTTP ${res.status}: ${await res.text()}`);
        }
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      }

      const base =
        provider === "groq"
          ? "https://api.groq.com/openai/v1/chat/completions"
          : "https://openrouter.ai/api/v1/chat/completions";
      const res = await fetch(base, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt + context }],
          temperature: cfg.temperature ?? 0.7,
          max_tokens: cfg.max_tokens,
        }),
      });
      if (!res.ok) {
        throw new Error(`LLM HTTP ${res.status}: ${await res.text()}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content ?? "";
    });

    return {
      output: { provider, model, text: value, attempts },
      error: null,
    };
  } catch (err) {
    return {
      output: null,
      error: err instanceof Error ? err.message : "LLM call failed.",
    };
  }
}

/* ------------------------------------------------------------------ */
/* http_request                                                       */
/* ------------------------------------------------------------------ */

export interface HttpConfig {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export async function executeHttpRequest(
  config: Record<string, unknown>
): Promise<StepResult> {
  const cfg = config as HttpConfig;
  const method = (cfg.method ?? "GET").toUpperCase();
  const url = asString(cfg.url);
  if (!/^https?:\/\//i.test(url)) {
    return { output: null, error: "http_request requires a valid http(s) URL." };
  }

  const headers: Record<string, string> = { ...(cfg.headers ?? {}) };
  let body: string | undefined;
  if (method !== "GET" && cfg.body !== undefined && cfg.body !== null) {
    body =
      typeof cfg.body === "string" ? cfg.body : JSON.stringify(cfg.body);
    if (!headers["content-type"] && !headers["Content-Type"]) {
      headers["content-type"] = "application/json";
    }
  }

  try {
    const { value, attempts } = await withRetry(3, async () => {
      const res = await fetch(url, { method, headers, body });
      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        /* keep raw text */
      }
      return {
        status: res.status,
        ok: res.ok,
        body: parsed,
        attempts: 0,
      };
    });

    return {
      output: { status: value.status, ok: value.ok, body: value.body, attempts },
      error: null,
    };
  } catch (err) {
    return {
      output: null,
      error: err instanceof Error ? err.message : "HTTP request failed.",
    };
  }
}

/* ------------------------------------------------------------------ */
/* db_write (controlled, safe destination only)                       */
/* ------------------------------------------------------------------ */

/**
 * Controlled database write. We do NOT execute arbitrary SQL from the step
 * config. The only supported, schema-safe destination is the dedicated
 * `workflow_results` table, scoped to the current run via workflow_run_id
 * (which is itself org-isolated through the run -> workflow -> org chain).
 * Privileged: caller must be owner (enforced by the executor before calling).
 */
export async function executeDbWrite(
  config: Record<string, unknown>,
  prevOutput: unknown,
  runId: string
): Promise<StepResult> {
  const payload = {
    source: "db_write",
    note: asString(config.note),
    value: prevOutput,
  };
  try {
    await hasuraAdminRequest<{ insert_workflow_results_one: { id: string } }>(
      `mutation WriteResult($run: uuid!, $payload: jsonb!) {
        insert_workflow_results_one(
          object: { workflow_run_id: $run, payload: $payload }
        ) { id }
      }`,
      { run: runId, payload }
    );
    return {
      output: { written: true, table: "workflow_results", workflow_run_id: runId },
      error: null,
    };
  } catch (err) {
    return {
      output: null,
      error: err instanceof Error ? err.message : "db_write failed.",
    };
  }
}

/* ------------------------------------------------------------------ */
/* notify (server-side only; credentials never reach the browser)    */
/* ------------------------------------------------------------------ */

export interface NotifyConfig {
  channel?: "slack" | "email";
  message?: string;
}

export async function executeNotify(
  config: Record<string, unknown>,
  prevOutput: unknown
): Promise<StepResult> {
  const cfg = config as NotifyConfig;
  const channel = cfg.channel ?? "slack";
  const message =
    asString(cfg.message) ||
    `Workflow step produced: ${
      typeof prevOutput === "string"
        ? prevOutput
        : JSON.stringify(prevOutput)
    }`;

  const slackWebhook = process.env.WORKFLOW_NOTIFY_SLACK_WEBHOOK;

  if (channel === "slack" && slackWebhook) {
    try {
      const res = await fetch(slackWebhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: message }),
      });
      if (!res.ok) throw new Error(`Slack HTTP ${res.status}`);
      return {
        output: { delivered: true, channel, note: "Posted to Slack webhook." },
        error: null,
      };
    } catch (err) {
      return {
        output: null,
        error: err instanceof Error ? err.message : "notify failed.",
      };
    }
  }

  // No credentials configured: foundation records intent, does not pretend.
  return {
    output: {
      delivered: false,
      channel,
      note: "Notification not delivered: WORKFLOW_NOTIFY_SLACK_WEBHOOK is not configured on the server. (Foundation only.)",
    },
    error: null,
  };
}

/* ------------------------------------------------------------------ */
/* conditional_branch (deterministic, no eval)                        */
/* ------------------------------------------------------------------ */

export type ConditionOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "not_contains"
  | "truthy"
  | "falsy";

function resolvePath(value: unknown, path?: string): unknown {
  if (!path) return value;
  return path
    .split(".")
    .reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object" && key in (acc as object)) {
        return (acc as Record<string, unknown>)[key];
      }
      return undefined;
    }, value);
}

export function evaluateCondition(
  config: Record<string, unknown>,
  prevOutput: unknown
): boolean {
  const operator = (asString(config.operator) || "truthy") as ConditionOperator;
  const expected = config.value;
  const actual = resolvePath(prevOutput, asString(config.path) || undefined);

  switch (operator) {
    case "equals":
      return JSON.stringify(actual) === JSON.stringify(expected);
    case "not_equals":
      return JSON.stringify(actual) !== JSON.stringify(expected);
    case "contains": {
      const a = typeof actual === "string" ? actual : JSON.stringify(actual);
      const b = typeof expected === "string" ? expected : JSON.stringify(expected);
      return a.includes(b);
    }
    case "not_contains": {
      const a = typeof actual === "string" ? actual : JSON.stringify(actual);
      const b = typeof expected === "string" ? expected : JSON.stringify(expected);
      return !a.includes(b);
    }
    case "truthy":
      return Boolean(actual) && actual !== "" && actual !== 0;
    case "falsy":
      return !actual || actual === "" || actual === 0;
    default:
      return Boolean(actual);
  }
}
