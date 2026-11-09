import Link from "next/link";
import { InvestPanel } from "@/components/InvestPanel";

export default function InvestPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <div className="max-w-2xl">
        <p className="font-display text-4xl tracking-tight text-life sm:text-5xl">
          Invest
        </p>
        <h1 className="mt-4 text-lg font-medium text-stone-200 sm:text-xl">
          Spend life on the board — or cash holdings back into T.
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-stone-500">
          STOCKS, CRYPTO, and REAL_ESTATE clear against remaining life. Without
          Supabase env the book ticks locally; live mode reads{" "}
          <code className="text-stone-400">market_prices</code> and settles via{" "}
          <code className="text-stone-400">buy_asset</code> /{" "}
          <code className="text-stone-400">sell_asset</code>.
        </p>
      </div>

      <div className="mt-12">
        <InvestPanel />
      </div>

      <Link
        href="/"
        className="mt-14 inline-block text-sm text-life underline-offset-4 hover:underline"
      >
        ← Back to life
      </Link>
    </div>
  );
}
