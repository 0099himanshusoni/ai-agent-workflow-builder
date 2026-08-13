import { createClient } from "@nhost/nhost-js";
import { CookieStorage, DEFAULT_SESSION_KEY } from "@nhost/nhost-js/session";
import { nhostEnv } from "@/lib/nhost/env";

export const nhost = createClient({
  subdomain: nhostEnv.subdomain ?? "local",
  region: nhostEnv.region ?? "local",
  storage: new CookieStorage({
    cookieName: DEFAULT_SESSION_KEY,
  }),
});