import { nhostEnv } from "@/lib/nhost/env";

const ADMIN_SECRET = process.env.NHOST_ADMIN_SECRET;

export function hasAdminAccess(): boolean {
  return Boolean(ADMIN_SECRET && nhostEnv.subdomain && nhostEnv.region);
}

function graphqlUrl(): string {
  if (!nhostEnv.subdomain || !nhostEnv.region) {
    throw new Error(
      "Nhost is not configured. Set NEXT_PUBLIC_NHOST_SUBDOMAIN and NEXT_PUBLIC_NHOST_REGION."
    );
  }
  return `https://${nhostEnv.subdomain}.hasura.${nhostEnv.region}.nhost.run/v1/graphql`;
}

/**
 * Server-only GraphQL client that uses the Hasura admin secret. NEVER call this
 * from browser code and never expose NHOST_ADMIN_SECRET to the client.
 */
export async function hasuraAdminRequest<T = unknown>(
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  if (!ADMIN_SECRET) {
    throw new Error(
      "NHOST_ADMIN_SECRET is not configured on the server. The execution engine cannot reach Hasura."
    );
  }

  const res = await fetch(graphqlUrl(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hasura-admin-secret": ADMIN_SECRET,
    },
    body: JSON.stringify({ query, variables }),
  });

  const json = (await res.json()) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };

  if (json.errors && json.errors.length > 0) {
    throw new Error(json.errors.map((e) => e.message ?? "Error").join("; "));
  }
  if (!res.ok) {
    throw new Error(`Hasura request failed with status ${res.status}.`);
  }
  return json.data as T;
}
