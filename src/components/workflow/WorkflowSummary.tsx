import type { MembershipRole } from "@/lib/graphql/dashboard";

interface WorkflowSummaryProps {
  total: number;
  active: number;
  archived: number;
  organization: string | null;
  role: MembershipRole | null;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-800">
      <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {label}
      </dt>
      <dd className="mt-1 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        {value}
      </dd>
    </div>
  );
}

export function WorkflowSummary({
  total,
  active,
  archived,
  organization,
  role,
}: WorkflowSummaryProps) {
  return (
    <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Workflow Summary
      </h3>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Total Workflows" value={total} />
        <Stat label="Active" value={active} />
        <Stat label="Archived" value={archived} />
        <Stat label="Organization" value={organization ?? "Unavailable"} />
        <Stat label="Role" value={role ? capitalize(role) : "Unavailable"} />
      </dl>
    </div>
  );
}
