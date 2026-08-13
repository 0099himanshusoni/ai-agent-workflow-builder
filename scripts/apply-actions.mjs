/**
 * Apply Task 10 metadata to the Nhost (Hasura) project:
 *   1. creates the `triggerWorkflowRun` synchronous Hasura Action whose webhook
 *      handler is the Next.js route app/api/actions/triggerWorkflowRun.
 *   2. grants the action permission to the authenticated "user" role.
 *   3. tracks the new workflow_results table + its relationships.
 *   4. applies org-isolated permissions for workflow_results.
 *
 * NEVER runs SQL and NEVER touches the admin secret outside this tooling
 * process. The PostgreSQL migration (nhost/migrations/.../up.sql) must be
 * applied first (Nhost migration pipeline) so the table physically exists.
 *
 * Server-only secrets come from the environment:
 *   NHOST_ADMIN_SECRET            (required)
 *   NEXT_PUBLIC_NHOST_SUBDOMAIN   (from .env.local)
 *   NEXT_PUBLIC_NHOST_REGION      (from .env.local)
 *   ACTION_HANDLER_BASE_URL       (optional; the public URL of the Next.js app.
 *                                 If omitted, a relative handler path is used and
 *                                 HASURA_ACTION_HANDLER_BASE_URL must be set in
 *                                 the Nhost/Hasura action configuration.)
 *
 * Usage:
 *   $env:NHOST_ADMIN_SECRET="..." ; node scripts/apply-actions.mjs
 *   node scripts/apply-actions.mjs --dry-run
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dryRun = process.argv.includes("--dry-run");

function fail(message) {
  console.error(`\n[apply-actions] ERROR: ${message}`);
  process.exit(1);
}

function loadPublicEnv() {
  const envPath = resolve(ROOT, ".env.local");
  const values = {};
  if (!existsSync(envPath)) return values;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_[A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return values;
}

const env = loadPublicEnv();
const subdomain = env.NEXT_PUBLIC_NHOST_SUBDOMAIN;
const region = env.NEXT_PUBLIC_NHOST_REGION;
const adminSecret = process.env.NHOST_ADMIN_SECRET;
const handlerBase = process.env.ACTION_HANDLER_BASE_URL || "";
const handler = `${handlerBase}/api/actions/triggerWorkflowRun`;

if (!subdomain || !region) {
  fail("NEXT_PUBLIC_NHOST_SUBDOMAIN / NEXT_PUBLIC_NHOST_REGION missing from .env.local.");
}
if (!dryRun && !adminSecret) {
  fail("NHOST_ADMIN_SECRET environment variable is required (omit with --dry-run). Never commit it.");
}

const BASE = `https://${subdomain}.hasura.${region}.nhost.run`;

async function metadata(op, args) {
  const payload = { type: op, args };
  if (dryRun) {
    console.log(`\n[dry-run] ${op}:\n${JSON.stringify(payload, null, 2)}`);
    return;
  }
  console.log(`\n[apply] ${op}`);
  const res = await fetch(`${BASE}/v1/metadata`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hasura-admin-secret": adminSecret,
    },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = json.error ?? json.message ?? res.status;
    // Tolerate idempotent re-applies.
    if (typeof msg === "string" && /already exists|already tracked|exists/i.test(msg)) {
      console.log(`  skipped (already exists): ${msg}`);
      return json;
    }
    fail(`metadata op "${op}" failed: ${msg}`);
  }
  return json;
}

async function applyPermissions() {
  const table = { schema: "public", name: "workflow_results" };
  const filter = {
    workflow_run: {
      workflow: {
        organization: { org_members: { user_id: { _eq: "X-Hasura-User-Id" } } },
      },
    },
  };
  for (const role of ["owner", "editor", "viewer"]) {
    await metadata("pg_create_select_permission", {
      source: "default",
      table,
      role,
      permission: { columns: "*", filter, allow_aggregations: true },
    });
    if (role === "viewer") continue;
    for (const op of ["insert", "update", "delete"]) {
      await metadata(`pg_create_${op}_permission`, {
        source: "default",
        table,
        role,
        permission: { columns: "*", filter, check: filter, set: {} },
      });
    }
  }
}

async function main() {
  const actionDef = {
    name: "triggerWorkflowRun",
    kind: "synchronous",
    arguments: [{ name: "workflow_id", type: "uuid!", description: "Workflow to execute" }],
    output_type: {
      fields: [
        { name: "workflow_run_id", type: "uuid!" },
        { name: "status", type: "String!" },
      ],
    },
    handler,
    forward_client_headers: false,
  };

  await metadata("create_action", actionDef);
  await metadata("create_action_permission", {
    action: "triggerWorkflowRun",
    role: "user",
  });

  const approveActionDef = {
    name: "approveStep",
    kind: "synchronous",
    arguments: [
      { name: "workflow_run_id", type: "uuid!", description: "Paused run to approve" },
      { name: "step_run_id", type: "uuid!", description: "Approval gate step run to approve" },
    ],
    output_type: {
      fields: [
        { name: "workflow_run_id", type: "uuid!" },
        { name: "status", type: "String!" },
      ],
    },
    handler: `${handlerBase}/api/actions/approveStep`,
    forward_client_headers: false,
  };

  await metadata("create_action", approveActionDef);
  await metadata("create_action_permission", {
    action: "approveStep",
    role: "user",
  });

  await metadata("pg_track_table", {
    source: "default",
    table: { schema: "public", name: "workflow_results" },
  });
  await metadata("pg_create_object_relationship", {
    table: { schema: "public", name: "workflow_results" },
    name: "workflow_run",
    using: { foreign_key_constraint_on: "workflow_run_id" },
  });
  await metadata("pg_create_array_relationship", {
    table: { schema: "public", name: "workflow_runs" },
    name: "results",
    using: {
      foreign_key_constraint_on: {
        table: { schema: "public", name: "workflow_results" },
        column: "workflow_run_id",
      },
    },
  });

  await applyPermissions();

  if (dryRun) {
    console.log("\nDRY-RUN: printed payloads only; zero API calls made.");
  } else {
    console.log(
      "\nDONE: triggerWorkflowRun action + workflow_results metadata applied."
    );
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
