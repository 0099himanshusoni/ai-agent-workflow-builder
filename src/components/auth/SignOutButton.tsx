"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/auth-context";

export function SignOutButton({ className }: { className?: string }) {
  const { signOut } = useAuth();
  const router = useRouter();

  return (
    <button
      type="button"
      onClick={async () => {
        await signOut();
        router.push("/signin");
        router.refresh();
      }}
      className={
        className ??
        "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
      }
    >
      Sign out
    </button>
  );
}
