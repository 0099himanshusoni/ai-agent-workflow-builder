"use client";

import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  useState,
  type ReactNode,
} from "react";
import { nhost } from "@/lib/nhost/client";
import type { StoredSession } from "@nhost/nhost-js/session";
import type { User } from "@nhost/nhost-js/auth";

let cachedSession: StoredSession | null = null;

function getSessionSnapshot(): StoredSession | null {
  return cachedSession;
}

export interface AuthUser {
  id: string;
  email?: string | null;
  displayName: string;
  avatarUrl: string;
}

export interface SignUpResult {
  needsVerification: boolean;
}

interface AuthContextValue {
  session: StoredSession | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<boolean>;
  signUp: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractErrorMessage(error: unknown): string {
  const e = error as {
    body?: { message?: string; error?: string };
    message?: string;
  };
  return (
    e?.body?.message ??
    e?.body?.error ??
    e?.message ??
    "Authentication failed. Please try again."
  );
}

function toAuthUser(session: StoredSession | null): AuthUser | null {
  const u: User | undefined = session?.user;
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName ?? u.email ?? "User",
    avatarUrl: u.avatarUrl ?? "",
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

 const session = useSyncExternalStore(
  (onChange) => {
    const unsubscribe = nhost.sessionStorage.onChange(() => {
      const nextSession = nhost.getUserSession();

      if (nextSession?.accessToken !== cachedSession?.accessToken) {
        cachedSession = nextSession;
        onChange();
      }
    });

    return unsubscribe;
  },
  getSessionSnapshot,
  () => null
);

  const signIn = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setError(null);
      setIsLoading(true);
      try {
        const res = await nhost.auth.signInEmailPassword({ email, password });
        if (!res.body.session) {
          setError(
            "Signed in, but no session was returned. Verify your email address if you have not already."
          );
          return false;
        }
        return true;
      } catch (err) {
        setError(extractErrorMessage(err));
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<SignUpResult> => {
      setError(null);
      setIsLoading(true);
      try {
        const res = await nhost.auth.signUpEmailPassword({
          email,
          password,
          options: displayName ? { displayName } : undefined,
        });
        if (!res.body.session) {
          return { needsVerification: true };
        }
        return { needsVerification: false };
      } catch (err) {
        setError(extractErrorMessage(err));
        return { needsVerification: false };
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    setError(null);
    try {
      const current = nhost.getUserSession();
      await nhost.auth.signOut({ refreshToken: current?.refreshToken });
    } catch {
      // Server-side sign-out is best-effort; always clear locally.
    } finally {
      nhost.clearSession();
    }
  }, []);

  const value: AuthContextValue = {
    session,
    user: toAuthUser(session),
    isAuthenticated: Boolean(session),
    isLoading,
    error,
    signIn,
    signUp,
    signOut,
  };

  return (
    <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an <AuthProvider>.");
  }
  return ctx;
}
