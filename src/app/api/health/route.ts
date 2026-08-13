import { NextResponse } from "next/server";
import { nhost } from "@/lib/nhost/client";
import { isNhostConfigured } from "@/lib/nhost/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const configured = isNhostConfigured();

  if (!configured) {
    return NextResponse.json({
      status: "ok",
      nhost: {
        configured: false,
        hint: "Set NEXT_PUBLIC_NHOST_SUBDOMAIN and NEXT_PUBLIC_NHOST_REGION in .env.local (see .env.example).",
      },
      graphql: { tested: false, reachable: null },
    });
  }

  let reachable: boolean;
  let note: string;

  try {
    await nhost.graphql.request(
      { query: "query { __typename }" },
      { signal: AbortSignal.timeout(10_000) }
    );
    reachable = true;
    note = "Hasura GraphQL endpoint responded to a minimal hello query.";
  } catch (error) {
    reachable = false;
    note =
      error instanceof Error
        ? `Hasura GraphQL endpoint could not be reached: ${error.message}`
        : "Hasura GraphQL endpoint could not be reached.";
  }

  return NextResponse.json({
    status: "ok",
    nhost: { configured: true },
    graphql: { tested: true, reachable, note },
  });
}