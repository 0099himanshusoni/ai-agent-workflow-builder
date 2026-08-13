import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-20">
      <p className="text-sm font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
        AI Agent Workflow Builder
      </p>
      <h1 className="mt-3 text-4xl font-bold tracking-tight text-zinc-900 sm:text-5xl dark:text-zinc-50">
        Design, connect, and run AI agent workflows.
      </h1>
      <p className="mt-5 max-w-2xl text-lg text-zinc-600 dark:text-zinc-300">
        A visual editor for composing AI agents into workflows you can trigger,
        monitor, and scale. Sign in to access your dashboard.
      </p>

      <div className="mt-10 flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard"
          className="rounded-md bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          Go to dashboard
        </Link>
        <Link
          href="/signin"
          className="rounded-md border border-zinc-300 px-5 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-100 dark:border-neutral-700 dark:text-zinc-200 dark:hover:bg-neutral-800"
        >
          Sign in
        </Link>
        <Link
          href="/signup"
          className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
        >
          Create an account
        </Link>
      </div>
    </main>
  );
}
