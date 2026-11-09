"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { Sparkline } from "@/components/Sparkline";
import type { MarketResponse, TradeResponse } from "@/lib/marketApi";
import {
  tickMockPrices,
  type MarketPriceRow,
} from "@/lib/mockMarket";
import { mockLifeHeaders } from "@/lib/mockLifeHeader";
import { generateMockHistory } from "@/lib/gbm";
import {
  formatDeltaSeconds,
  formatDurationSeconds,
  formatPnlRate,
} from "@/lib/formatDuration";
import {
  ASSET_META,
  buyCostT,
  sellProceedsT,
  type AssetId,
} from "@/lib/tradeAssets";
import { assetMessageKey } from "@/lib/i18n/messages";
import {
  DIVIDEND_INTERVAL_MS,
  applyBuyCostBasis,
  applySellCostBasis,
  assetsInGenre,
  computeDividendPayoutT,
  ensureLastDividendAt,
  readCostBasis,
  readLastDividendAt,
  readRealizedPnlT,
  seedCostBasisFromPrices,
  unrealizedPnl,
  writeCostBasis,
  writeLastDividendAt,
  writeRealizedPnlT,
  type CostBasisMap,
  type InvestGenre,
} from "@/lib/playerStats";

export type InvestPanelProps = {
  accessToken?: string;
};

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      mode: "mock" | "live";
      prices: MarketPriceRow[];
      tradeNote: string;
    };

type PendingTrade = {
  side: "buy" | "sell";
  amount: number;
  costOrProceeds: number;
};

type HistoryMap = Record<AssetId, number[]>;

function formatPrice(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return n >= 100 ? n.toFixed(1) : n.toFixed(3);
}

function holdingsFromRows(
  rows: { assetId: AssetId; amount: number }[]
): Record<AssetId, number> {
  const out = {} as Record<AssetId, number>;
  for (const row of rows) {
    out[row.assetId] = Number(row.amount) || 0;
  }
  return out;
}

function seedHistories(prices: MarketPriceRow[]): HistoryMap {
  const out = {} as HistoryMap;
  for (const row of prices) {
    out[row.assetId] = generateMockHistory(row.assetId, row.priceInT, 28);
  }
  return out;
}

function appendHistories(
  prev: HistoryMap,
  prices: MarketPriceRow[],
  maxPoints = 36
): HistoryMap {
  const next = { ...prev };
  for (const row of prices) {
    const series = [...(next[row.assetId] ?? []), row.priceInT];
    next[row.assetId] = series.slice(-maxPoints);
  }
  return next;
}

function priceMap(prices: MarketPriceRow[]): Partial<Record<AssetId, number>> {
  const out: Partial<Record<AssetId, number>> = {};
  for (const row of prices) out[row.assetId] = row.priceInT;
  return out;
}

export function InvestPanel({ accessToken }: InvestPanelProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [genre, setGenre] = useState<InvestGenre>("stocks");
  const [selected, setSelected] = useState<AssetId>("AAPL");
  const [amountStr, setAmountStr] = useState("1");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingTrade | null>(null);
  const [histories, setHistories] = useState<HistoryMap>({} as HistoryMap);
  const [costBasis, setCostBasis] = useState<CostBasisMap>(() =>
    typeof window === "undefined" ? ({} as CostBasisMap) : readCostBasis()
  );
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dividendRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const genreAssets = useMemo(() => assetsInGenre(genre), [genre]);

  useEffect(() => {
    if (!genreAssets.includes(selected)) {
      setSelected(genreAssets[0] ?? "AAPL");
      setPending(null);
    }
  }, [genre, genreAssets, selected]);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(mockLifeHeaders(life.remainingTimeT) as Record<string, string>),
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return headers;
  }, [accessToken, life.remainingTimeT]);

  useEffect(() => {
    if (!life.ready) return;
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

        if (data.mode === "live") {
          life.setHoldings(holdingsFromRows(data.holdings));
          life.syncFromServer({
            remainingTimeT: data.remainingTimeT,
            lastCalculatedAt: data.lastCalculatedAt,
            isDead: data.isDead,
            mode: "live",
          });
        }

        const prices = data.prices;
        const seeded = seedCostBasisFromPrices(
          life.holdings,
          priceMap(prices)
        );
        setCostBasis(seeded);
        ensureLastDividendAt(Date.now());
        setHistories(seedHistories(prices));
        setState({
          status: "ready",
          mode: data.mode,
          prices,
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate once life is ready
  }, [life.ready, accessToken]);

  const mode = state.status === "ready" ? state.mode : null;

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
        const prices = tickMockPrices(prev.prices);
        setHistories((h) => appendHistories(h, prices));
        return { ...prev, prices };
      });
    }, 4_000);

    return () => {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
    };
  }, [mode]);

  // Hourly dividends for stocks + real estate (not crypto).
  useEffect(() => {
    if (state.status !== "ready" || life.isDead) return;

    const tryPay = () => {
      if (life.isDead) return;
      const last = readLastDividendAt() ?? ensureLastDividendAt();
      const now = Date.now();
      if (now - last < DIVIDEND_INTERVAL_MS) return;

      const intervals = Math.floor((now - last) / DIVIDEND_INTERVAL_MS);
      if (intervals <= 0) return;

      setState((prev) => {
        if (prev.status !== "ready") return prev;
        const perInterval = computeDividendPayoutT(
          life.holdings,
          priceMap(prev.prices)
        );
        const payout = perInterval * intervals;
        if (payout > 0) {
          queueMicrotask(() => {
            life.adjustLifeSeconds(payout);
            setFlash(
              t("investDividendFlash", {
                amount: formatDurationSeconds(payout, locale),
              })
            );
          });
        }
        writeLastDividendAt(last + intervals * DIVIDEND_INTERVAL_MS);
        return prev;
      });
    };

    tryPay();
    dividendRef.current = setInterval(tryPay, 15_000);
    return () => {
      if (dividendRef.current) {
        clearInterval(dividendRef.current);
        dividendRef.current = null;
      }
    };
  }, [state.status, life, life.isDead, life.holdings, locale, t]);

  function requestTrade(side: "buy" | "sell") {
    if (state.status !== "ready") return;
    if (life.isDead) {
      setTradeError(t("investDeadBlocked"));
      return;
    }
    const amount = Number(amountStr);
    if (!(amount > 0) || !Number.isFinite(amount)) {
      setTradeError(t("investAmountError"));
      return;
    }
    const priceRow = state.prices.find((p) => p.assetId === selected);
    if (!priceRow) {
      setTradeError(t("investPriceError"));
      return;
    }
    const costOrProceeds =
      side === "buy"
        ? buyCostT(amount, priceRow.priceInT)
        : sellProceedsT(amount, priceRow.priceInT);
    setTradeError(null);
    setPending({ side, amount, costOrProceeds });
  }

  async function confirmTrade() {
    if (state.status !== "ready" || !pending) return;
    const priceRow = state.prices.find((p) => p.assetId === selected);
    if (!priceRow) {
      setTradeError(t("investPriceError"));
      return;
    }

    setBusy(true);
    setTradeError(null);
    setFlash(null);

    try {
      const payload: Record<string, unknown> = {
        side: pending.side,
        assetId: selected,
        amount: pending.amount,
      };
      if (state.mode === "mock") {
        payload.mockState = {
          remainingTimeT: Math.floor(life.remainingTimeT),
          isDead: life.isDead,
          holdings: life.holdings,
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

      const heldBefore = life.holdings[selected] ?? 0;
      if (pending.side === "buy") {
        const nextBasis = applyBuyCostBasis(
          costBasis,
          heldBefore,
          selected,
          pending.amount,
          priceRow.priceInT
        );
        writeCostBasis(nextBasis);
        setCostBasis(nextBasis);
      } else {
        const { basis, realizedT } = applySellCostBasis(
          costBasis,
          heldBefore,
          selected,
          pending.amount,
          priceRow.priceInT
        );
        writeCostBasis(basis);
        setCostBasis(basis);
        const nextRealized = readRealizedPnlT() + realizedT;
        writeRealizedPnlT(nextRealized);
      }

      life.adjustLifeSeconds(body.deltaT);
      life.setHoldings(holdingsFromRows(body.holdings));
      setFlash(
        `${pending.side === "buy" ? t("investFlashBuy") : t("investFlashSell")} ${pending.amount} ${t(assetMessageKey(selected))} · ${formatDeltaSeconds(body.deltaT, locale)}`
      );
      setPending(null);
    } catch (err) {
      setTradeError(err instanceof Error ? err.message : "trade failed");
    } finally {
      setBusy(false);
    }
  }

  if (!life.ready || state.status === "loading") {
    return (
      <p className="font-mono text-sm tracking-wide text-[color:var(--muted)]">
        {t("investLoading")}
      </p>
    );
  }

  if (state.status === "error") {
    return (
      <p className="text-sm text-[color:var(--danger)]" role="alert">
        {t("investError")}: {state.message}
      </p>
    );
  }

  const visiblePrices = state.prices.filter((p) =>
    genreAssets.includes(p.assetId)
  );
  const price = state.prices.find((p) => p.assetId === selected)?.priceInT ?? 0;
  const held = life.holdings[selected] ?? 0;
  const amount = Number(amountStr);
  const estCost =
    amount > 0 && Number.isFinite(amount) ? buyCostT(amount, price) : 0;
  const estProceeds =
    amount > 0 && Number.isFinite(amount) ? sellProceedsT(amount, price) : 0;
  const selectedHistory = histories[selected] ?? [];
  const selectedUp =
    selectedHistory.length >= 2
      ? selectedHistory[selectedHistory.length - 1]! >= selectedHistory[0]!
      : true;
  const selectedPnl = unrealizedPnl(
    held,
    costBasis[selected] ?? 0,
    price
  );

  const tabs: { id: InvestGenre; label: string }[] = [
    { id: "stocks", label: t("investTabStocks") },
    { id: "crypto", label: t("investTabCrypto") },
    { id: "real_estate", label: t("investTabRealEstate") },
  ];

  return (
    <div className="space-y-8">
      <div
        className="grid grid-cols-3 gap-1"
        role="tablist"
        aria-label={t("investMarket")}
      >
        {tabs.map((tab) => {
          const active = genre === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setGenre(tab.id)}
              className={`min-h-11 px-1 text-center text-[13px] font-semibold tracking-wide transition ${
                active
                  ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                  : "border border-[color:var(--line)] bg-[color:var(--surface)] text-[color:var(--muted)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <p className="text-xs leading-relaxed text-[color:var(--muted)]">
        {t("investDividendHint")}
      </p>

      <section>
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("investMarket")}
          {state.mode === "mock" ? t("investMockTick") : ""}
          <span className="ml-2 font-mono normal-case tracking-normal text-[color:var(--muted)]">
            · {t("investMode")}{" "}
            {state.mode === "mock" ? t("modeMock") : t("modeLive")}
          </span>
        </p>
        <ul className="mt-4 grid grid-cols-1 gap-3">
          {visiblePrices.map((row) => {
            const active = row.assetId === selected;
            const series = histories[row.assetId] ?? [];
            const up =
              series.length >= 2
                ? series[series.length - 1]! >= series[0]!
                : true;
            const amt = life.holdings[row.assetId] ?? 0;
            const pnl = unrealizedPnl(
              amt,
              costBasis[row.assetId] ?? 0,
              row.priceInT
            );
            return (
              <li key={row.assetId}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(row.assetId);
                    setPending(null);
                  }}
                  className={`w-full border px-4 py-4 text-left transition ${
                    active
                      ? "border-[color:var(--accent)] bg-[color:var(--accent)]/10 text-[color:var(--accent)]"
                      : "border-[color:var(--line)] bg-[color:var(--surface)] text-[color:var(--ink)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="block font-mono text-[11px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
                        {ASSET_META[row.assetId].symbol}
                      </span>
                      <span className="mt-1 block text-sm font-medium">
                        {t(assetMessageKey(row.assetId))}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block font-mono text-xl tabular-nums tracking-tight">
                        {formatPrice(row.priceInT)}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-[color:var(--muted)]">
                        {t("investPriceUnit")}
                      </span>
                    </div>
                  </div>
                  <div
                    className={`mt-3 h-11 ${
                      up
                        ? "text-[color:var(--gain)]"
                        : "text-[color:var(--danger)]"
                    }`}
                  >
                    <Sparkline values={series} height={44} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 font-mono text-xs">
                    <span className="text-[color:var(--muted)]">
                      {t("investHeld")} {formatPrice(amt)}
                    </span>
                    {amt > 0 ? (
                      <span
                        className={
                          pnl.amountT > 0
                            ? "text-[color:var(--gain)]"
                            : pnl.amountT < 0
                              ? "text-[color:var(--danger)]"
                              : "text-[color:var(--muted)]"
                        }
                      >
                        {t("investPnl")}{" "}
                        {formatDurationSeconds(pnl.amountT, locale, {
                          signed: true,
                        })}{" "}
                        ({formatPnlRate(pnl.rate)})
                      </span>
                    ) : null}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="border-t border-[color:var(--line)] pt-8">
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("investTrade")} · {t(assetMessageKey(selected))}
        </p>

        <div
          className={`mt-4 h-16 ${
            selectedUp
              ? "text-[color:var(--gain)]"
              : "text-[color:var(--danger)]"
          }`}
        >
          <p className="mb-1 text-[10px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
            {t("investChartLabel")}
          </p>
          <Sparkline values={selectedHistory} height={48} />
        </div>

        {held > 0 ? (
          <p
            className={`mt-3 font-mono text-sm tabular-nums ${
              selectedPnl.amountT > 0
                ? "text-[color:var(--gain)]"
                : selectedPnl.amountT < 0
                  ? "text-[color:var(--danger)]"
                  : "text-[color:var(--muted)]"
            }`}
          >
            {t("investPnl")}{" "}
            {formatDurationSeconds(selectedPnl.amountT, locale, {
              signed: true,
            })}{" "}
            · {t("investPnlRate")} {formatPnlRate(selectedPnl.rate)}
          </p>
        ) : null}

        <div className="mt-6 space-y-5">
          <label className="block">
            <span className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
              {t("investAmount")}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                setPending(null);
              }}
              disabled={life.isDead || busy}
              className="mt-2 block w-full min-h-12 border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-3 py-3 font-mono text-base text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
            />
          </label>

          <div className="space-y-1 font-mono text-xs text-[color:var(--muted)]">
            <p>
              {t("investCost")}:{" "}
              <span className="text-[color:var(--ink)]">
                {formatDurationSeconds(estCost, locale)}
              </span>
            </p>
            <p>
              {t("investProceeds")}:{" "}
              <span className="text-[color:var(--ink)]">
                {formatDurationSeconds(estProceeds, locale)}
              </span>
            </p>
            <p>
              {t("investHeld")}:{" "}
              <span className="text-[color:var(--ink)]">
                {formatPrice(held)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              disabled={life.isDead || busy}
              onClick={() => requestTrade("buy")}
              className="min-h-12 border border-[color:var(--accent)] bg-[color:var(--accent)] px-5 py-3 text-sm font-semibold text-[color:var(--death-ink)] transition hover:bg-[color:var(--accent-deep)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("investBuy")}
            </button>
            <button
              type="button"
              disabled={life.isDead || busy || held <= 0}
              onClick={() => requestTrade("sell")}
              className="min-h-12 border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-5 py-3 text-sm font-semibold text-[color:var(--ink)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("investSell")}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {pending ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-6 space-y-3 border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/8 px-4 py-4"
            >
              <p className="text-sm text-[color:var(--ink)]">
                {pending.side === "buy"
                  ? t("investConfirmBuy")
                  : t("investConfirmSell")}
                <span className="mt-1 block font-mono text-[color:var(--accent)]">
                  {pending.amount} × {formatPrice(price)} →{" "}
                  {formatDeltaSeconds(
                    pending.side === "buy"
                      ? -pending.costOrProceeds
                      : pending.costOrProceeds,
                    locale
                  )}
                </span>
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmTrade()}
                  className="min-h-12 border border-[color:var(--accent)] bg-[color:var(--accent)] px-4 py-3 text-sm font-semibold text-[color:var(--death-ink)] disabled:opacity-50"
                >
                  {busy
                    ? "…"
                    : pending.side === "buy"
                      ? t("investConfirmBuy")
                      : t("investConfirmSell")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPending(null)}
                  className="min-h-11 px-3 py-2 text-sm text-[color:var(--muted)] hover:text-[color:var(--ink)]"
                >
                  {t("investCancel")}
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {flash ? (
          <p
            className="mt-4 font-mono text-sm text-[color:var(--gain)]"
            role="status"
          >
            {flash}
          </p>
        ) : null}
        {tradeError ? (
          <p className="mt-4 text-sm text-[color:var(--danger)]" role="alert">
            {tradeError}
          </p>
        ) : null}
        <p className="mt-4 text-xs leading-relaxed text-[color:var(--muted)]">
          {state.tradeNote}
        </p>
        <p className="mt-2 text-xs text-[color:var(--muted)]">
          {t("investRankingsViaHome")}
        </p>
      </section>

      <section className="border-t border-[color:var(--line)] pt-8">
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("investHoldings")} · {tabs.find((x) => x.id === genre)?.label}
        </p>
        <dl className="mt-4 grid grid-cols-1 gap-2">
          {genreAssets.map((id) => {
            const amt = life.holdings[id] ?? 0;
            const rowPrice =
              state.prices.find((p) => p.assetId === id)?.priceInT ?? 0;
            const pnl = unrealizedPnl(amt, costBasis[id] ?? 0, rowPrice);
            return (
              <div
                key={id}
                className="flex items-center justify-between gap-3 border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-3"
              >
                <div className="min-w-0">
                  <dt className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                    {ASSET_META[id].symbol}
                  </dt>
                  <dd className="mt-1 font-mono text-lg tabular-nums text-[color:var(--ink)]">
                    {formatPrice(amt)}
                  </dd>
                </div>
                {amt > 0 ? (
                  <p
                    className={`shrink-0 text-right font-mono text-xs tabular-nums ${
                      pnl.amountT > 0
                        ? "text-[color:var(--gain)]"
                        : pnl.amountT < 0
                          ? "text-[color:var(--danger)]"
                          : "text-[color:var(--muted)]"
                    }`}
                  >
                    {formatDurationSeconds(pnl.amountT, locale, {
                      signed: true,
                    })}
                    <span className="mt-0.5 block opacity-80">
                      {formatPnlRate(pnl.rate)}
                    </span>
                  </p>
                ) : (
                  <p className="font-mono text-xs text-[color:var(--muted)]">
                    —
                  </p>
                )}
              </div>
            );
          })}
        </dl>
      </section>
    </div>
  );
}

export default InvestPanel;
