import Link from "next/link";
import { LifeTimerGate } from "@/components/LifeTimerGate";

export default function HomePage() {
  return (
    <div className="mx-auto flex min-h-[calc(100vh-4.5rem)] max-w-5xl flex-col justify-center px-6 py-16">
      <section className="max-w-2xl">
        <p className="font-display text-5xl leading-none tracking-tight text-life sm:text-7xl">
          TIME LEAK
        </p>
        <h1 className="mt-6 text-xl font-medium text-stone-200 sm:text-2xl">
          Your life is the currency.
        </h1>
        <p className="mt-3 max-w-lg text-base leading-relaxed text-stone-400">
          Remaining seconds drain in real time. Invest them, or stake them in a
          duel — when the clock hits zero, you are gone.
        </p>
      </section>

      <section className="mt-14 border-t border-white/10 pt-10">
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Remaining life
        </p>
        <div className="mt-4 text-life">
          <LifeTimerGate />
        </div>
        <p className="mt-4 max-w-md text-sm text-stone-500">
          Demo syncs via <code className="text-stone-400">/api/life/sync</code>.
          Without Supabase env vars you get a mock 24h balance.
        </p>
      </section>

      <nav className="mt-14 flex flex-wrap gap-4">
        <Link
          href="/invest"
          className="border border-life/40 bg-life/10 px-5 py-3 text-sm font-medium text-life transition hover:bg-life/20"
        >
          Invest
        </Link>
        <Link
          href="/snatch"
          className="border border-white/15 px-5 py-3 text-sm font-medium text-stone-300 transition hover:border-life/40 hover:text-life"
        >
          Time Snatch
        </Link>
      </nav>
    </div>
  );
}
