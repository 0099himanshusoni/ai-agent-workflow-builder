import { cookies } from "next/headers";
import { createServerClient } from "@nhost/nhost-js";
import { DEFAULT_SESSION_KEY } from "@nhost/nhost-js/session";
import type { StoredSession } from "@nhost/nhost-js/session";
import { nhostEnv } from "@/lib/nhost/env";

export async function getNhostServerClient() {
  const cookieStore = await cookies();

  return createServerClient({
    subdomain: nhostEnv.subdomain ?? "local",
    region: nhostEnv.region ?? "local",
    storage: {
      get: (): StoredSession | null => {
        const raw = cookieStore.get(DEFAULT_SESSION_KEY)?.value;
        if (!raw) {
          return null;
        }
        try {
          return JSON.parse(raw) as StoredSession;
        } catch {
          return null;
        }
      },
      set: (value: StoredSession) => {
        cookieStore.set(DEFAULT_SESSION_KEY, JSON.stringify(value), {
          path: "/",
          httpOnly: false,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          maxAge: 60 * 60 * 24 * 30,
        });
      },
      remove: () => {
        cookieStore.delete(DEFAULT_SESSION_KEY);
      },
    },
  });
}