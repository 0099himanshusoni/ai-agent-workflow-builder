/**
 * Create and verify ONLY the Hasura permission/security layer for the
 * AI Agent Workflow Builder on the Nhost cloud project. The PostgreSQL
 * schema is assumed already applied (Task 4). This script NEVER runs SQL
 * and NEVER uses the run_sql metadata API. It only:
 *
 *   1. creates the view -> organizations metadata relationship (manual config)
 *   2. creates select/insert/update/delete permissions from
 *      scripts/permissions-metadata.json for roles owner/editor/viewer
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
 *   $env:NHOST_ADMIN_SECRET="..." ; node scripts/apply-permissions.mjs
 *   node scripts/apply-permissions.mjs --dry-run      # prints payloads, zero API calls
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`\n[apply-permissions] ERROR: ${message}`);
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

async function rawMeta(op, args) {
  const res = await fetch(`${BASE}/v1/metadata`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hasura-admin-secret": adminSecret,
    },
    body: JSON.stringify({ type: op, args }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(`${json.error ?? res.status} ${json.message ?? ""}`);
  }
  return json;
}

function strip(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function buildOps(manifest) {
  const ops = [];
  for (const vr of manifest.viewRelationships ?? []) {
    ops.push({
      type: "pg_create_object_relationship",
      args: {
        table: { schema: "public", name: vr.view },
        name: vr.name,
        using: {
          manual_configuration: {
            remote_table: { schema: "public", name: vr.using.remote_table },
            column_mapping: { [vr.using.column]: "id" },
          },
        },
      },
    });
  }
  for (const p of manifest.permissions) {
    const table = { schema: "public", name: p.table };
    const role = p.role;
    if (p.select) {
      ops.push({
        type: "pg_create_select_permission",
        args: { table, role, permission: strip(p.select) },
      });
    }
    if (p.insert) {
      ops.push({
        type: "pg_create_insert_permission",
        args: { table, role, permission: strip(p.insert) },
      });
    }
    if (p.update) {
      ops.push({
        type: "pg_create_update_permission",
        args: { table, role, permission: strip(p.update) },
      });
    }
    if (p.delete) {
      ops.push({
        type: "pg_create_delete_permission",
        args: { table, role, permission: strip(p.delete) },
      });
    }
  }
  return ops;
}

async function applyOp(op) {
  if (op.type.includes("permission")) {
    const dropType = op.type.replace("create", "drop");
    try {
      await rawMeta(dropType, { table: op.args.table, role: op.args.role });
    } catch {
      // ignore: permission may not exist yet
    }
    await rawMeta(op.type, op.args);
  } else if (op.type.includes("relationship")) {
    try {
      await rawMeta(op.type, op.args);
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      if (/already exists|field with name/i.test(msg)) {
        console.log(`  (skipped ${op.type} "${op.args.name}": already exists)`);
      } else {
        throw e;
      }
    }
  }
}

async function dropStrayOrgMemberWritePermissions() {
  // The canonical permission model grants org_members NO direct
  // insert/update/delete (see AGENTS.md). A column preset (`set`) on the
  // deployed org_members insert permission that hardcodes `role: "owner "`
  // (trailing space) writes an invalid org_member_role value and surfaces as
  // `invalid input value for enum org_member_role: "owner "`. Remove any
  // stray org_members write permissions so re-applying the metadata cannot
  // leave that trailing-space writer in place. Select is preserved.
  const table = { schema: "public", name: "org_members" };
  for (const role of ["owner", "editor", "viewer"]) {
    for (const op of ["insert", "update", "delete"]) {
      try {
        await rawMeta(`pg_drop_${op}_permission`, { table, role });
      } catch {
        // ignore: permission may not exist
      }
    }
  }
}

async function main() {
  const manifest = JSON.parse(
    readFileSync(resolve(ROOT, "scripts", "permissions-metadata.json"), "utf8")
  );
  if (!dryRun) {
    await dropStrayOrgMemberWritePermissions();
  }
  const ops = buildOps(manifest);

  if (dryRun) {
    console.log(
      `\n[permissions] DRY-RUN: ${ops.length} metadata operations planned; zero API calls will be made.`
    );
    for (const op of ops) {
      console.log(
        `\n[dry-run] ${op.type} payload:\n${JSON.stringify(op, null, 2)}`
      );
    }
    console.log("\nDRY-RUN: printed permission payloads only; zero API calls made.");
    return;
  }

  for (const op of ops) {
    console.log(`\n[apply] ${op.type} ${op.args.table.name} / ${op.args.role ?? ""}`);
    await applyOp(op);
  }
  console.log(`\nDONE: applied ${ops.length} permission operations to Nhost.`);
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
