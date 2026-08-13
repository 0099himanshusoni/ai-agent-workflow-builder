## Objective
- Build an AI Agent Workflow Builder: Next.js 16 + React 19 + TypeScript + Nhost (Hasura GraphQL + Postgres) + Apollo Client + @xyflow/react, delivered in small verified tasks. Tasks 1–10 complete; Task 11 not started.

## Important Details
- Hard constraints: NO Docker/Ubuntu/WSL/Python/Flask/FastAPI/MongoDB/Redis/other backend. No secrets in repo or client code. `.env*` gitignored except `.env.example`. Never expose `NHOST_ADMIN_SECRET` or any LLM/Slack key to browser (no `NEXT_PUBLIC_*`). Server-only secrets used by the execution engine + tooling only.
- Stack pinned: Next.js 16.3.0, React 19, TypeScript 5, Tailwind 4, ESLint 9, `@nhost/nhost-js` 4.8.0, `@apollo/client` 4.2.11, `@apollo/client-integration-nextjs`, `graphql` 16, `graphql-ws` 6, `@xyflow/react` 12.11.3.
- Nhost SDK v4.8.0 vanilla TS; browser `nhost` uses `CookieStorage` key `DEFAULT_SESSION_KEY="nhostSession"`. Auth API: `nhost.auth.signUpEmailPassword`, `signInEmailPassword`, `signOut`, `getUser()` (returns `FetchResponse<User>` with `body: User`), `sessionStorage.onChange()`.
- Hasura role model: owner/editor/viewer. `org_members` has NO direct INSERT/UPDATE/DELETE. Org isolation via row filter `workflow → organization → org_members: {user_id: {_eq: "X-Hasura-User-Id"}}`.
- Enums (authoritative): `workflow_status` = `active`|`archived`; `workflow_run_status` = `pending`|`running`|`paused`|`completed`|`failed`; `step_type` = `llm_call`|`http_request`|`db_write`|`notify`|`conditional_branch`|`approval_gate`; `trigger_type` = `manual`|`webhook`|`scheduled`|`database_event`; `step_run_status` = `pending`|`running`|`paused`|`completed`|`failed`|`skipped`. (Note: SQL enum is `public.step_type`, NOT `workflow_step_type`.)
- `organizations` quota columns: `usage_calls_used int`, `usage_calls_allowed int` (default 0 = unlimited), `usage_period_start timestamptz`. `workflow_runs`: `id, workflow_id, status, started_at, completed_at, paused_at, error, created_at`. `step_runs`: `id, workflow_run_id, workflow_step_id, status, input jsonb, output jsonb, error text, attempt_count int default 1, approved_by, approved_at, started_at, completed_at, UNIQUE(workflow_run_id, workflow_step_id)`.
- Hasura Action `triggerWorkflowRun(workflow_id: uuid!)` → output `{ workflow_run_id: uuid!, status: String! }`. Implemented as a Next.js route webhook (`/api/actions/triggerWorkflowRun`); the action is defined in Hasura metadata via `scripts/apply-actions.mjs` (admin-secret + `/v1/metadata` pattern, mirrors `apply-schema.mjs`/`apply-permissions.mjs`). The browser calls the action through Hasura (with user JWT); Hasura forwards session variables to the webhook.
- Execution engine runs server-side with `NHOST_ADMIN_SECRET` (header `x-hasura-admin-secret`), performing its own authorization (does NOT trust client role/org). Quota reserved atomically via `UPDATE ... WHERE usage_calls_used < usage_calls_allowed _inc 1` (race-safe).
- Apollo v4: `gql` from `@apollo/client` root; hooks from `@apollo/client/react`. Lint rule `react-hooks/set-state-in-effect` forbids synchronous setState in effects.

## Work State
### Completed
- Task 1–5: schema (7 tables + view + 20 relationships), permissions (owner/editor/viewer), verified live.
- Task 6 (Auth): CookieStorage client, `AuthProvider`+`useAuth`, auth UI, protected dashboard. Lint+build ✅.
- Task 7 (Org/Workflow Dashboard): `dashboard.ts`, `WorkflowForm`, DashboardClient. `workflow_status` only `active`|`archived`; `org_members` SELECT for editor/viewer added. Lint+build ✅.
- Task 8 (Visual Editor): `workflowEditor.ts`, `StepNode`/`StepConfigPanel`/`AddStepForm`, `WorkflowEditor` (ReactFlow, two-phase reindex, viewer read-only). Lint+build ✅.
- Task 9 (Workflow Triggers): `triggers.ts`, `AddTriggerForm`, `TriggerPanel`; "Triggers (n)" drawer. Lint+build ✅.
- Task 10 (Execution Engine Foundation): Hasura Action `triggerWorkflowRun` + Next.js webhook handler implementing auth (Layer 1 org+role, Layer 2 privileged-step owner gate), atomic quota reserve, workflow_run/step_run lifecycle, sequential step execution in `position` order, retries for `llm_call`/`http_request`, deterministic `conditional_branch` (no eval), `approval_gate` pause, safe failure handling, `db_write`→safe `workflow_results` table, `notify`→server Slack webhook (foundation mode if unset), manual-trigger Run button in editor (owner/editor; viewer disabled). Migration `1786534226999_task10_execution` adds `workflow_results`. `scripts/apply-actions.mjs` creates the action + permissions + tracks `workflow_results`. `.env.example` documents server-only vars. Lint (clean) + build ✅.
  - **Testing limitation:** This sandbox has no Docker/Nhost runtime, so the engine was verified by `lint`+`build` only — not executed against a live database. Live verification (real run, failure, retry, approval pause, unauthorized, quota) requires a running Nhost project with the migration applied and `apply-actions.mjs` run.

### Active
- (none)

### Blocked
- (none)

## Next Move
- Await user direction. Do NOT start Task 11 (e.g., approve/resume action, live runs subscription UI, automatic webhook/scheduled/database_event execution) until requested.

## Relevant Files
- `E:\AI-Agent-Workflow-Builder\nhost\migrations\default\1786534226757_init_schema\up.sql` — base schema/enums.
- `E:\AI-Agent-Workflow-Builder\nhost\migrations\default\1786534226999_task10_execution\{up,down}.sql` — `workflow_results` table.
- `E:\AI-Agent-Workflow-Builder\scripts\apply-actions.mjs` — creates Hasura Action + `workflow_results` track/relationships/permissions.
- `E:\AI-Agent-Workflow-Builder\src\lib\hasura\admin.ts` — server-only admin GraphQL client (`x-hasura-admin-secret`).
- `E:\AI-Agent-Workflow-Builder\src\lib\engine\{types,errors,auth,quota,steps,executor}.ts` — execution engine.
- `E:\AI-Agent-Workflow-Builder\src\app\api\actions\triggerWorkflowRun\route.ts` — Action webhook handler.
- `E:\AI-Agent-Workflow-Builder\src\lib\graphql\execution.ts` — `RUN_WORKFLOW` mutation + types.
- `E:\AI-Agent-Workflow-Builder\src\app\dashboard\workflows\[workflowId]\WorkflowEditor.tsx` — Run button (owner/editor).
- `E:\AI-Agent-Workflow-Builder\scripts\{schema-metadata,permissions-metadata}.json`, `apply-schema.mjs`, `apply-permissions.mjs` — prior metadata tooling (unchanged).
- `E:\AI-Agent-Workflow-Builder\.env.example` — server-only vars documented (LLM/notify/admin/action handler base).

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
