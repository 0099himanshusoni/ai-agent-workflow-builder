This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Database schema (Nhost / Hasura / PostgreSQL)

Source of truth lives in `nhost/migrations/default/1786534226757_init_schema/`:

- `up.sql` — creates 6 enum types, 7 tables (`organizations`, `org_members`,
  `workflows`, `workflow_steps`, `workflow_triggers`, `workflow_runs`,
  `step_runs`), foreign keys to `auth.users`, uniqueness constraints
  (`org_members(org_id, user_id)`, `workflow_steps(workflow_id, position)`,
  `step_runs(workflow_run_id, workflow_step_id)`), non-negative quota checks,
  indexes, and the view `organization_current_month_usage`.
- `down.sql` — drops everything created by `up.sql`.

Hasura metadata (tracked tables/view + relationships, **no permissions yet**)
is declared in `scripts/schema-metadata.json` and applied additively through
the Hasura Metadata API — auth/storage metadata is never replaced and the
script never executes SQL against the database.

### Applying the Hasura metadata

The apply script talks to the Nhost cloud project directly (no Docker, no CLI):

```powershell
$env:NHOST_ADMIN_SECRET = "<admin secret from the Nhost dashboard>"   # never committed
node scripts/apply-schema.mjs
node scripts/apply-schema.mjs --verify-only   # re-check without applying
```

The script tracks the 7 tables + the usage view, creates all relationships
from the manifest, then verifies the GraphQL schema via admin introspection.
Database DDL is NOT part of this script — the schema is applied through the
Nhost SQL Editor / migration pipeline (`nhost/migrations/.../up.sql`).

### Usage aggregation (view)

`organization_current_month_usage` counts, per organization, workflow
**runs started in the current calendar month (UTC)** as `runs_started`
(this maps to `usage_calls_used` semantics: one run = one call), plus
`runs_completed`, `runs_failed`, and `avg_duration_seconds`
(average `completed_at - started_at`). Organizations with no runs this
month still appear with zero counts. Quota enforcement is not implemented yet.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
