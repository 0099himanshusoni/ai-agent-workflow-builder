import { hasuraAdminRequest } from "@/lib/hasura/admin";
import { HttpError } from "@/lib/engine/errors";

export interface QuotaResult {
  allowed: number;
  used: number;
  reserved: boolean;
}

/**
 * Atomic quota check + reserve. We read the current usage for a friendly early
 * rejection, then perform a single atomic UPDATE ... WHERE usage_calls_used <
 * usage_calls_allowed. Because the UPDATE is conditional at the database level,
 * two concurrent requests cannot both pass the gate: the first reserves a unit
 * and the second sees usage_calls_used already at the limit and affects 0 rows.
 * One unit is consumed per run initiated (reserved up front), which is what
 * keeps concurrent executions from bypassing the quota.
 */
export async function reserveQuota(orgId: string): Promise<QuotaResult> {
  const cur = await hasuraAdminRequest<{
    organizations_by_pk: {
      usage_calls_allowed: number;
      usage_calls_used: number;
    } | null;
  }>(
    `query OrgQuota($org: uuid!) {
      organizations_by_pk(id: $org) {
        usage_calls_allowed
        usage_calls_used
      }
    }`,
    { org: orgId }
  );

  const org = cur.organizations_by_pk;
  if (!org) {
    throw new HttpError(404, "Organization not found.");
  }

  const allowed = org.usage_calls_allowed;
  const used = org.usage_calls_used;

  // Unlimited when allowed is 0 (common dev default) — skip the reserve.
  if (allowed === 0) {
    return { allowed, used, reserved: true };
  }

  if (used >= allowed) {
    return { allowed, used, reserved: false };
  }

  const upd = await hasuraAdminRequest<{
    update_organizations: { affected_rows: number };
  }>(
    `mutation ReserveQuota($org: uuid!, $limit: Int!) {
      update_organizations(
        where: { id: { _eq: $org }, usage_calls_used: { _lt: $limit } }
        _inc: { usage_calls_used: 1 }
      ) { affected_rows }
    }`,
    { org: orgId, limit: allowed }
  );

  return {
    allowed,
    used,
    reserved: upd.update_organizations.affected_rows === 1,
  };
}
