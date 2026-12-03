import MandateForm from "@/components/MandateForm";
import PortfolioTable from "@/components/PortfolioTable";
import DecisionLog from "@/components/DecisionLog";
import ResearchMode from "@/components/ResearchMode";

const REPO_URL = "https://github.com/ketong112/paper-trader-agent";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-10 font-sans sm:px-6 sm:py-16">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-medium tracking-wide text-blue-700 dark:text-blue-300">
          Base Stocks Maxxing Season · Track: Agentic Stock Finance
        </p>
        <h1 className="text-4xl font-bold tracking-tight">Paper Trader Agent</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          An agent that researches and paper-trades tokenized stocks for you — with virtual money.
        </p>
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <strong>Paper trading — uang virtual.</strong> Harga mark-to-market dari Chainlink NAV (mainnet) +
          Alpaca. Bukan uang nyata, bukan saran investasi, tanpa janji return.
        </p>
      </header>

      <MandateForm />
      <PortfolioTable />
      <DecisionLog />
      <ResearchMode />

      <footer className="flex flex-col gap-2 border-t border-zinc-200 pt-4 text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        <p>
          Dibangun oleh{" "}
          <span className="font-medium text-zinc-700 dark:text-zinc-300">ardi ketong</span> untuk{" "}
          <strong>Base Stocks Maxxing Season</strong> · Paper trading saja — uang virtual.
        </p>
        <p>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="text-blue-700 underline dark:text-blue-300">
            github.com/ketong112/paper-trader-agent
          </a>
        </p>
        <p className="text-xs">
          Token saham (B20) di Base: data publik Tokenized Stocks API + Chainlink NAV. Keputusan agen di-anchor
          onchain di Base Sepolia.
        </p>
      </footer>
    </main>
  );
}
