export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-6 py-16 font-sans">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium tracking-wide text-emerald-600">
          Base Stocks Maxxing Season
        </p>
        <h1 className="text-4xl font-bold tracking-tight">
          Paper Trader Agent
        </h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          An agent that researches and paper-trades tokenized stocks for you —
          with virtual money.
        </p>
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Paper trading — virtual money only. No real funds, no real trades.
        </p>
      </header>

      <section className="flex flex-col gap-3 rounded-xl border p-5">
        <h2 className="text-xl font-semibold">Your mandate</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Write your investing mandate in everyday language. The agent
          researches tokenized stocks on Base, then paper-trades within your
          mandate.
        </p>
        <textarea
          className="min-h-24 w-full rounded-lg border bg-transparent p-3 text-sm outline-none focus:border-emerald-500"
          placeholder="e.g. Focus on large-cap tech, keep risk low, rebalance weekly…"
          disabled
        />
        <button
          className="w-fit cursor-not-allowed rounded-full bg-zinc-300 px-5 py-2 text-sm font-medium text-zinc-500 dark:bg-zinc-800"
          disabled
        >
          Coming soon — agent wiring in progress
        </button>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border p-5">
        <h2 className="text-xl font-semibold">Portfolio</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Live mark-to-market portfolio valued via Chainlink NAV. No positions
          yet — connect your mandate first.
        </p>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border p-5">
        <h2 className="text-xl font-semibold">Decision log</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Every agent decision is anchored onchain on Base Sepolia, with an
          ERC-8004 agent identity. No decisions logged yet.
        </p>
      </section>

      <footer className="text-sm text-zinc-500">
        Built by ardi ketong · Paper trading only · Base Sepolia
      </footer>
    </main>
  );
}
