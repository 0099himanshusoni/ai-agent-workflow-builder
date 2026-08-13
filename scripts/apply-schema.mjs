/**
 * Apply and verify ONLY the Hasura metadata for the AI Agent Workflow Builder
 * on the Nhost cloud project. The PostgreSQL schema is assumed to be already
 * applied (Nhost SQL Editor / migration pipeline) — this script NEVER runs SQL
 * and NEVER uses the run_sql metadata API. It only:
 *
 *   1. tracks the 7 public tables + the usage view
 *   2. creates all relationships from scripts/schema-metadata.json
 *   3. verifies the GraphQL schema (admin introspection)
 *
 * Hasura metadata API (POST /v1/metadata), no Docker, no hasura-cli required.
 *
 * The Nhost admin secret must come from the environment (never stored,
 * never logged):  NHOST_ADMIN_SECRET
 *
 * Public project configuration is read from .env.local:
 *   NEXT_PUBLIC_NHOST_SUBDOMAIN, NEXT_PUBLIC_NHOST_REGION
 *
 * Usage:
 *   $env:NHOST_ADMIN_SECRET="..." ; node scripts/apply-schema.mjs
 *   node scripts/apply-schema.mjs --verify-only
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`\n[apply-metadata] ERROR: ${message}`);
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
const dryRun = process.argv.includes("--dry-run");
const adminSecret = process.env.NHOST_ADMIN_SECRET;

if (!subdomain || !region) {
  fail("NEXT_PUBLIC_NHOST_SUBDOMAIN / NEXT_PUBLIC_NHOST_REGION missing from .env.local.");
}
if (!dryRun && !adminSecret) {
  fail("NHOST_ADMIN_SECRET environment variable is required (omit with --dry-run). Never commit it.");
}

const BASE = `https://${subdomain}.hasura.${region}.nhost.run`;

async function metadata(op, args) {
  const payload = { type: op, args };
  console.log(
    `\n[debug] metadata request payload for "${op}":\n${JSON.stringify(payload, null, 2)}`
  );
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
    fail(`metadata op "${op}" failed: ${json.error ?? res.status} ${json.message ?? ""}`);
  }
  return json;
}

async function introspection(query) {
  const res = await fetch(`${BASE}/v1/graphql`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hasura-admin-secret": adminSecret,
    },
    body: JSON.stringify({ query }),
  });
  const json = await res.json();
  if (json.errors) {
    fail(`GraphQL introspection failed: ${JSON.stringify(json.errors[0])}`);
  }
  return json.data;
}

function loadManifest() {
  return JSON.parse(
    readFileSync(resolve(ROOT, "scripts", "schema-metadata.json"), "utf8")
  );
}

async function trackSchemaObjects(manifest) {
  console.log("\n[1/3] Tracking tables and view in Hasura...");
  for (const name of [...manifest.tables, manifest.view]) {
    await metadata("pg_track_table", {
      source: "default",
      table: { schema: "public", name },
    });
    console.log(`  tracked public.${name}`);
  }
  if (manifest.view) {
    console.log(`  tracked view public.${manifest.view}`);
  }
}

async function createRelationships(manifest) {
  console.log("\n[2/3] Creating relationships...");
  const dryRun = process.argv.includes("--dry-run");
  for (const rel of manifest.relationships) {
    const dot = rel.source.indexOf(".");
    const tableSchema = dot === -1 ? "public" : rel.source.slice(0, dot);
    const tableName = dot === -1 ? rel.source : rel.source.slice(dot + 1);
    let using;
    if (rel.using.remote_table) {
      using = {
        foreign_key_constraint_on: {
          table: { schema: "public", name: rel.using.remote_table },
          column: rel.using.column,
        },
      };
    } else {
      using = { foreign_key_constraint_on: rel.using.column };
    }
    const op =
      rel.type === "object"
        ? "pg_create_object_relationship"
        : "pg_create_array_relationship";
    const args = {
      table: { schema: tableSchema, name: tableName },
      name: rel.name,
      using,
    };
    if (dryRun) {
      console.log(
        `\n[dry-run] ${op} payload:\n${JSON.stringify({ type: op, args }, null, 2)}`
      );
      continue;
    }
    await metadata(op, args);
    console.log(`  ${rel.type} ${tableSchema}.${tableName}.${rel.name}`);
  }
}

async function verifyGraphql() {
  console.log("\n[3/3] Verifying GraphQL schema visibility (admin introspection)...");
  const root = await introspection(`query {
    __schema { queryType { fields { name } } }
  }`);
  const fields = root.__schema.queryType.fields.map((f) => f.name);
  const expected = [
    "organizations",
    "org_members",
    "workflows",
    "workflow_steps",
    "workflow_triggers",
    "workflow_runs",
    "step_runs",
    "organization_current_month_usage",
  ];
  const missing = expected.filter((n) => !fields.includes(n));
  console.log(
    missing.length === 0
      ? "  root query fields: all 8 present."
      : `  MISSING root query fields: ${missing.join(", ")}`
  );

  const rel = await introspection(`query {
    organizations: __type(name: "organizations") { fields { name } }
    workflows: __type(name: "workflows") { fields { name } }
    step_runs: __type(name: "step_runs") { fields { name } }
    org_members: __type(name: "org_members") { fields { name } }
    workflow_runs: __type(name: "workflow_runs") { fields { name } }
    auth_users: __type(name: "auth_users") { fields { name } }
  }`);
  const names = (t) => (t ? t.fields.map((f) => f.name).sort() : []);
  const check = (label, type, wanted) => {
    const found = wanted.filter((w) => names(rel[type]).includes(w));
    console.log(`  ${label}: ${found.length}/${wanted.length} -> ${found.join(", ")}`);
    return found.length === wanted.length;
  };
  const okRelations = [
    check("organizations.workflows/org_members", "organizations", ["workflows", "org_members"]),
    check("workflows.steps/triggers/runs", "workflows", ["steps", "triggers", "runs"]),
    check("step_runs.run/step/approver", "step_runs", ["workflow_run", "workflow_step", "approved_by_user"]),
    check("org_members.organization/user", "org_members", ["organization", "user"]),
    check("workflow_runs.step_runs", "workflow_runs", ["step_runs"]),
  ];

  return missing.length === 0 && okRelations.every(Boolean);
}

async function main() {
  const verifyOnly = process.argv.includes("--verify-only");
  const manifest = loadManifest();

  if (verifyOnly) {
    const ok = await verifyGraphql();
    console.log(ok ? "\nDONE: metadata verified." : "\nDONE with missing objects.");
    return;
  }

  if (dryRun) {
    await createRelationships(manifest);
    console.log("\nDRY-RUN: printed relationship payloads only; zero API calls made.");
    return;
  }

  if (process.argv.includes("--relationships-only")) {
    await createRelationships(manifest);
    const ok = await verifyGraphql();
    console.log(
      ok
        ? "\nDONE: relationships created and verified (tracking skipped per --relationships-only)."
        : "\nDONE with missing objects — inspect the output above."
    );
    return;
  }

  await trackSchemaObjects(manifest);
  await createRelationships(manifest);
  const ok = await verifyGraphql();
  console.log(
    ok
      ? "\nDONE: metadata applied and verified on Nhost."
      : "\nDONE with missing objects — inspect the output above."
  );
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));