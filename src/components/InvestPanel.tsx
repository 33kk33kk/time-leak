"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MarketResponse, TradeResponse } from "@/lib/marketApi";
import {
  MOCK_DEMO_USER_ID,
  tickMockPrices,
  type MarketPriceRow,
  type RankingRow,
} from "@/lib/mockMarket";
import { ASSET_IDS, type AssetId } from "@/lib/tradeAssets";
import { RankingsList } from "@/components/RankingsList";

export type InvestPanelProps = {
  /** Optional bearer token for live Supabase mode. */
  accessToken?: string;
};

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      mode: "mock" | "live";
      remainingTimeT: number;
      isDead: boolean;
      lastCalculatedAt: string;
      prices: MarketPriceRow[];
      holdings: Record<AssetId, number>;
      rankings: RankingRow[];
      tradeNote: string;
    };

function formatLife(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function formatPrice(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return n >= 100 ? n.toFixed(1) : n.toFixed(3);
}

function holdingsFromRows(
  rows: { assetId: AssetId; amount: number }[]
): Record<AssetId, number> {
  const out = Object.fromEntries(
    ASSET_IDS.map((id) => [id, 0])
  ) as Record<AssetId, number>;
  for (const row of rows) {
    out[row.assetId] = Number(row.amount) || 0;
  }
  return out;
}

export function InvestPanel({ accessToken }: InvestPanelProps) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [selected, setSelected] = useState<AssetId>("STOCKS");
  const [amountStr, setAmountStr] = useState("1");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const authHeaders = useCallback((): HeadersInit => {
    const headers: HeadersInit = { "Content-Type": "application/json" };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return headers;
  }, [accessToken]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch("/api/market", {
          method: "GET",
          headers: authHeaders(),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          if (!cancelled) {
            setState({
              status: "error",
              message: body?.error ?? `market failed (${res.status})`,
            });
          }
          return;
        }
        const data = (await res.json()) as MarketResponse;
        if (cancelled) return;
        setState({
          status: "ready",
          mode: data.mode,
          remainingTimeT: data.remainingTimeT,
          isDead: data.isDead,
          lastCalculatedAt: data.lastCalculatedAt,
          prices: data.prices,
          holdings: holdingsFromRows(data.holdings),
          rankings: data.rankings,
          tradeNote: data.tradeNote,
        });
      } catch (err) {
        if (!cancelled) {
          setState({
            status: "error",
            message: err instanceof Error ? err.message : "market failed",
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authHeaders]);

  const mode = state.status === "ready" ? state.mode : null;
  const isDead = state.status === "ready" ? state.isDead : true;

  // Local GBM tick only in mock mode — live prices come from market_prices / Edge batch.
  useEffect(() => {
    if (mode !== "mock") {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
      return;
    }

    tickRef.current = setInterval(() => {
      setState((prev) => {
        if (prev.status !== "ready" || prev.mode !== "mock") return prev;
        return {
          ...prev,
          prices: tickMockPrices(prev.prices),
        };
      });
    }, 4_000);

    return () => {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
    };
  }, [mode]);

  // Soft local drain of displayed remaining T between syncs.
  useEffect(() => {
    if (state.status !== "ready" || isDead) return;
    const id = setInterval(() => {
      setState((prev) => {
        if (prev.status !== "ready" || prev.isDead) return prev;
        const next = Math.max(0, prev.remainingTimeT - 1);
        return {
          ...prev,
          remainingTimeT: next,
          isDead: next <= 0,
        };
      });
    }, 1_000);
    return () => clearInterval(id);
  }, [state.status, isDead]);

  async function submitTrade(side: "buy" | "sell") {
    if (state.status !== "ready") return;
    const amount = Number(amountStr);
    if (!(amount > 0) || !Number.isFinite(amount)) {
      setTradeError("Enter an amount greater than 0.");
      return;
    }

    const priceRow = state.prices.find((p) => p.assetId === selected);
    if (!priceRow) {
      setTradeError("Missing price for asset.");
      return;
    }

    setBusy(true);
    setTradeError(null);
    setFlash(null);

    try {
      const payload: Record<string, unknown> = {
        side,
        assetId: selected,
        amount,
      };
      if (state.mode === "mock") {
        payload.mockState = {
          remainingTimeT: state.remainingTimeT,
          isDead: state.isDead,
          holdings: state.holdings,
          priceInT: priceRow.priceInT,
        };
      }

      const res = await fetch("/api/trade", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as TradeResponse & { error?: string };
      if (!res.ok) {
        setTradeError(body.error ?? `trade failed (${res.status})`);
        return;
      }

      setState((prev) => {
        if (prev.status !== "ready") return prev;
        return {
          ...prev,
          remainingTimeT: body.remainingTimeT,
          isDead: body.isDead,
          holdings: holdingsFromRows(body.holdings),
        };
      });
      setFlash(
        `${side === "buy" ? "Bought" : "Sold"} ${amount} ${selected} · Δ ${body.deltaT} T`
      );
    } catch (err) {
      setTradeError(err instanceof Error ? err.message : "trade failed");
    } finally {
      setBusy(false);
    }
  }

  if (state.status === "loading") {
    return (
      <p className="font-mono text-sm tracking-wide text-stone-500">
        Loading market…
      </p>
    );
  }

  if (state.status === "error") {
    return (
      <p className="text-sm text-red-400" role="alert">
        Market error: {state.message}
      </p>
    );
  }

  const price = state.prices.find((p) => p.assetId === selected)?.priceInT ?? 0;
  const held = state.holdings[selected] ?? 0;
  const highlightId =
    state.mode === "mock"
      ? MOCK_DEMO_USER_ID
      : state.rankings.find((r) => r.displayName === "You")?.userId;

  return (
    <div className="space-y-12">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
              Remaining life T
            </p>
            <p
              className={`mt-2 font-mono text-3xl tabular-nums sm:text-4xl ${
                state.isDead ? "text-red-400" : "text-life"
              }`}
            >
              {state.isDead ? "TIME UP" : formatLife(state.remainingTimeT)}
            </p>
            <p className="mt-2 font-mono text-xs text-stone-600">
              {Math.floor(state.remainingTimeT).toLocaleString()} s · mode{" "}
              <span className="text-stone-400">{state.mode}</span>
            </p>
          </div>
          <p className="max-w-xs text-right text-xs leading-relaxed text-stone-600">
            {state.tradeNote}
          </p>
        </div>
      </section>

      <section>
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Market prices
          {state.mode === "mock" ? " · local tick" : ""}
        </p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {state.prices.map((row) => {
            const active = row.assetId === selected;
            return (
              <li key={row.assetId}>
                <button
                  type="button"
                  onClick={() => setSelected(row.assetId)}
                  className={`w-full border px-4 py-4 text-left transition ${
                    active
                      ? "border-life/50 bg-life/10 text-life"
                      : "border-white/10 bg-transparent text-stone-300 hover:border-life/30"
                  }`}
                >
                  <span className="block text-xs uppercase tracking-[0.18em] text-stone-500">
                    {row.assetId.replace("_", " ")}
                  </span>
                  <span className="mt-2 block font-mono text-2xl tabular-nums">
                    {formatPrice(row.priceInT)}
                    <span className="ml-1 text-sm text-stone-500">T</span>
                  </span>
                  <span className="mt-2 block font-mono text-xs text-stone-600">
                    held {formatPrice(state.holdings[row.assetId] ?? 0)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="border-t border-white/10 pt-10">
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Trade · {selected}
        </p>
        <p className="mt-2 text-sm text-stone-400">
          Cost / proceeds = amount × {formatPrice(price)} T (
          {selected === "CRYPTO" ? "volatile" : "quoted"}). Buys ceil; sells
          floor.
        </p>

        <div className="mt-6 flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="text-xs uppercase tracking-[0.16em] text-stone-500">
              Amount
            </span>
            <input
              type="number"
              min="0"
              step="any"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              disabled={state.isDead || busy}
              className="mt-2 block w-40 border border-white/15 bg-ink-950/60 px-3 py-2 font-mono text-sm text-stone-100 outline-none focus:border-life/50"
            />
          </label>
          <button
            type="button"
            disabled={state.isDead || busy}
            onClick={() => void submitTrade("buy")}
            className="border border-life/40 bg-life/10 px-5 py-2.5 text-sm font-medium text-life transition hover:bg-life/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Buy (spend T)
          </button>
          <button
            type="button"
            disabled={state.isDead || busy || held <= 0}
            onClick={() => void submitTrade("sell")}
            className="border border-white/15 px-5 py-2.5 text-sm font-medium text-stone-300 transition hover:border-life/40 hover:text-life disabled:cursor-not-allowed disabled:opacity-40"
          >
            Sell (gain T)
          </button>
        </div>

        {flash ? (
          <p className="mt-4 font-mono text-sm text-emerald-400/90" role="status">
            {flash}
          </p>
        ) : null}
        {tradeError ? (
          <p className="mt-4 text-sm text-red-400" role="alert">
            {tradeError}
          </p>
        ) : null}
      </section>

      <section className="border-t border-white/10 pt-10">
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Holdings
        </p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          {ASSET_IDS.map((id) => (
            <div key={id} className="border-l border-white/10 pl-4">
              <dt className="text-xs uppercase tracking-[0.16em] text-stone-500">
                {id.replace("_", " ")}
              </dt>
              <dd className="mt-1 font-mono text-xl tabular-nums text-stone-200">
                {formatPrice(state.holdings[id] ?? 0)}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border-t border-white/10 pt-10">
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Asset rankings
          {state.mode === "mock" ? " · mock" : " · top 10"}
        </p>
        <div className="mt-4">
          <RankingsList
            rankings={state.rankings}
            highlightUserId={highlightId}
          />
        </div>
      </section>
    </div>
  );
}

export default InvestPanel;
