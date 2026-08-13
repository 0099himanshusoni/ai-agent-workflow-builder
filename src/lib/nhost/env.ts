export const nhostEnv = {
  subdomain: process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN,
  region: process.env.NEXT_PUBLIC_NHOST_REGION,
} as const;

export function isNhostConfigured(): boolean {
  return Boolean(nhostEnv.subdomain && nhostEnv.region);
}

export function assertNhostConfigured(): void {
  if (!isNhostConfigured()) {
    throw new Error(
      "Nhost is not configured. Set NEXT_PUBLIC_NHOST_SUBDOMAIN and NEXT_PUBLIC_NHOST_REGION in .env.local (see .env.example)."
    );
  }
}