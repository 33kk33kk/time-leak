"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { Sparkline } from "@/components/Sparkline";
import { TradeConfirmModal } from "@/components/TradeConfirmModal";
import type { MarketResponse, TradeResponse } from "@/lib/marketApi";
import {
  mockSeedPrices,
  tickMockPrices,
  type MarketPriceRow,
} from "@/lib/mockMarket";
import { mockLifeHeaders } from "@/lib/mockLifeHeader";
import { safeFetch } from "@/lib/safeFetch";
import { generateMockHistory } from "@/lib/gbm";
import {
  formatCountdownClock,
  formatDeltaSeconds,
  formatDurationSeconds,
  formatPnlRate,
} from "@/lib/formatDuration";
import {
  ASSET_IDS,
  ASSET_META,
  applyBuy,
  applySell,
  buyCostT,
  maxBuyAmount,
  maxBuySpendableT,
  sellProceedsT,
  type AssetId,
  type TradeState,
} from "@/lib/tradeAssets";
import { assetMessageKey } from "@/lib/i18n/messages";
import {
  ASSET_FLAVOR,
  GENRE_ACCENT,
  estimateDividendT,
  seriesChangeRate,
} from "@/lib/assetFlavor";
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
  readTradeConfirmEnabled,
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

function pnlTone(n: number): string {
  if (n > 0) return "text-[color:var(--gain)]";
  if (n < 0) return "text-[color:var(--danger)]";
  return "text-[color:var(--muted)]";
}

export function InvestPanel({ accessToken }: InvestPanelProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [genre, setGenre] = useState<InvestGenre>("stocks");
  /** Only one expanded asset at a time; null = all collapsed. */
  const [expanded, setExpanded] = useState<AssetId | null>(null);
  const [amountStr, setAmountStr] = useState("1");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingTrade | null>(null);
  const [confirmEnabled, setConfirmEnabled] = useState(true);
  const [histories, setHistories] = useState<HistoryMap>({} as HistoryMap);
  const [costBasis, setCostBasis] = useState<CostBasisMap>(() =>
    typeof window === "undefined" ? ({} as CostBasisMap) : readCostBasis()
  );
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dividendRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const genreAssets = useMemo(() => assetsInGenre(genre), [genre]);

  useEffect(() => {
    setConfirmEnabled(readTradeConfirmEnabled());
    const sync = () => setConfirmEnabled(readTradeConfirmEnabled());
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  useEffect(() => {
    if (expanded != null && !genreAssets.includes(expanded)) {
      setExpanded(null);
      setPending(null);
    }
  }, [genre, genreAssets, expanded]);

  const lifeTRef = useRef(life.remainingTimeT);
  lifeTRef.current = life.remainingTimeT;

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(mockLifeHeaders(lifeTRef.current) as Record<string, string>),
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return headers;
  }, [accessToken]);

  const hydrateMockMarket = useCallback(() => {
    const prices = mockSeedPrices();
    const seeded = seedCostBasisFromPrices(life.holdings, priceMap(prices));
    setCostBasis(seeded);
    ensureLastDividendAt(Date.now());
    setHistories(seedHistories(prices));
    setState({
      status: "ready",
      mode: "mock",
      prices,
      tradeNote: "Offline mock — local prices; server unreachable.",
    });
  }, [life.holdings]);

  useEffect(() => {
    if (!life.ready) return;
    let cancelled = false;

    (async () => {
      const result = await safeFetch("/api/market", {
        method: "GET",
        headers: authHeaders(),
      });
      if (cancelled) return;

      if (!result.ok) {
        hydrateMockMarket();
        return;
      }

      const data = result.json as MarketResponse;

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
    }, 6_000);

    return () => {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
    };
  }, [mode]);

  const holdingsRef = useRef(life.holdings);
  holdingsRef.current = life.holdings;
  const isDeadRef = useRef(life.isDead);
  isDeadRef.current = life.isDead;
  const adjustLifeRef = useRef(life.adjustLifeSeconds);
  adjustLifeRef.current = life.adjustLifeSeconds;

  useEffect(() => {
    if (state.status !== "ready" || isDeadRef.current) return;

    const tryPay = () => {
      if (isDeadRef.current) return;
      const last = readLastDividendAt() ?? ensureLastDividendAt();
      const now = Date.now();
      if (now - last < DIVIDEND_INTERVAL_MS) return;
      const intervals = Math.floor((now - last) / DIVIDEND_INTERVAL_MS);
      if (intervals <= 0) return;

      setState((prev) => {
        if (prev.status !== "ready") return prev;
        const perInterval = computeDividendPayoutT(
          holdingsRef.current,
          priceMap(prev.prices)
        );
        const payout = perInterval * intervals;
        if (payout > 0) {
          queueMicrotask(() => {
            adjustLifeRef.current(payout);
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
  }, [state.status, locale, t]);

  async function executeTrade(
    assetId: AssetId,
    side: "buy" | "sell",
    amount: number
  ) {
    if (state.status !== "ready") return;
    const priceRow = state.prices.find((p) => p.assetId === assetId);
    if (!priceRow) {
      setTradeError(t("investPriceError"));
      return;
    }

    setBusy(true);
    setTradeError(null);
    setFlash(null);

    const applyLocalTrade = (): TradeResponse | null => {
      const tradeState: TradeState = {
        remainingTimeT: Math.floor(life.remainingTimeT),
        isDead: life.isDead,
        holdings: Object.fromEntries(
          ASSET_IDS.map((id) => [id, life.holdings[id] ?? 0])
        ) as TradeState["holdings"],
      };
      try {
        const result =
          side === "buy"
            ? applyBuy(tradeState, assetId, amount, priceRow.priceInT)
            : applySell(tradeState, assetId, amount, priceRow.priceInT);
        return {
          mode: "mock",
          remainingTimeT: result.remainingTimeT,
          isDead: result.isDead,
          assetId: result.assetId,
          amount: result.amount,
          priceInT: result.priceInT,
          deltaT: result.deltaT,
          holdings: ASSET_IDS.map((id) => ({
            assetId: id,
            amount: result.holdings[id] ?? 0,
          })),
          note: "Local mock trade (server unreachable).",
        };
      } catch (err) {
        const raw = err instanceof Error ? err.message : "trade failed";
        setTradeError(
          raw === "BUY_LIFE_FLOOR" || raw.includes("BUY_LIFE_FLOOR")
            ? t("investBuyLifeFloor")
            : raw
        );
        return null;
      }
    };

    const payload: Record<string, unknown> = {
      side,
      assetId,
      amount,
    };
    if (state.mode === "mock") {
      payload.mockState = {
        remainingTimeT: Math.floor(life.remainingTimeT),
        isDead: life.isDead,
        holdings: life.holdings,
        priceInT: priceRow.priceInT,
      };
    }

    const result = await safeFetch("/api/trade", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });

    let body: TradeResponse | null = null;
    if (result.ok) {
      body = result.json as TradeResponse;
    } else if (state.mode === "mock") {
      body = applyLocalTrade();
    } else {
      const errMsg = result.error ?? "";
      setTradeError(
        errMsg.includes("BUY_LIFE_FLOOR")
          ? t("investBuyLifeFloor")
          : errMsg
      );
      setBusy(false);
      return;
    }
    if (!body) {
      setBusy(false);
      return;
    }

    const heldBefore = life.holdings[assetId] ?? 0;
    if (side === "buy") {
      const nextBasis = applyBuyCostBasis(
        costBasis,
        heldBefore,
        assetId,
        amount,
        priceRow.priceInT
      );
      writeCostBasis(nextBasis);
      setCostBasis(nextBasis);
    } else {
      const { basis, realizedT } = applySellCostBasis(
        costBasis,
        heldBefore,
        assetId,
        amount,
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
      `${side === "buy" ? t("investFlashBuy") : t("investFlashSell")} ${amount} ${t(assetMessageKey(assetId))} · ${formatDeltaSeconds(body.deltaT, locale)}`
    );
    setPending(null);
    setBusy(false);
  }

  function requestTrade(side: "buy" | "sell") {
    if (state.status !== "ready" || expanded == null) return;
    if (life.isDead) {
      setTradeError(t("investDeadBlocked"));
      return;
    }
    const amount = Number(amountStr);
    if (!(amount > 0) || !Number.isFinite(amount)) {
      setTradeError(t("investAmountError"));
      return;
    }
    const priceRow = state.prices.find((p) => p.assetId === expanded);
    if (!priceRow) {
      setTradeError(t("investPriceError"));
      return;
    }
    if (side === "sell") {
      const held = life.holdings[expanded] ?? 0;
      if (amount > held) {
        setTradeError(t("investAmountError"));
        return;
      }
    }
    const costOrProceeds =
      side === "buy"
        ? buyCostT(amount, priceRow.priceInT)
        : sellProceedsT(amount, priceRow.priceInT);
    if (side === "buy") {
      const spendable = maxBuySpendableT(life.remainingTimeT);
      if (costOrProceeds > spendable) {
        setTradeError(t("investBuyLifeFloor"));
        return;
      }
    }
    setTradeError(null);

    if (!confirmEnabled) {
      void executeTrade(expanded, side, amount);
      return;
    }
    setPending({ side, amount, costOrProceeds });
  }

  function setMaxSell(held: number) {
    if (!(held > 0)) return;
    // Preserve readable precision without floating junk.
    const rounded = Math.floor(held * 1e8) / 1e8;
    setAmountStr(String(rounded));
    setPending(null);
    setTradeError(null);
  }

  async function confirmTrade() {
    if (!pending || expanded == null) return;
    await executeTrade(expanded, pending.side, pending.amount);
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
  const activeId = expanded;
  const price =
    activeId != null
      ? (state.prices.find((p) => p.assetId === activeId)?.priceInT ?? 0)
      : 0;
  const amount = Number(amountStr);

  let markValue = 0;
  let unrealizedTotal = 0;
  let hourlyIncome = 0;
  for (const row of state.prices) {
    const amt = life.holdings[row.assetId] ?? 0;
    if (!(amt > 0)) continue;
    markValue += amt * row.priceInT;
    unrealizedTotal += unrealizedPnl(
      amt,
      costBasis[row.assetId] ?? 0,
      row.priceInT
    ).amountT;
    hourlyIncome += estimateDividendT(row.assetId, amt, row.priceInT);
  }
  const cashT = life.remainingTimeT;
  const totalWealth = cashT + markValue;

  const tabs: { id: InvestGenre; label: string }[] = [
    { id: "stocks", label: t("investTabStocks") },
    { id: "crypto", label: t("investTabCrypto") },
    { id: "real_estate", label: t("investTabRealEstate") },
  ];

  function selectAsset(id: AssetId) {
    setExpanded((prev) => (prev === id ? null : id));
    setPending(null);
    setTradeError(null);
  }

  return (
    <div className="space-y-3">
      {/* Portfolio + genre tabs stick together under app chrome — no overlap. */}
      <div
        className="chrome-glass sticky z-30 -mx-3 space-y-2 border-b border-[color:var(--line)] px-3 pb-2 pt-1 sm:-mx-4 sm:px-4"
        style={{
          top: "var(--app-chrome-h, calc(env(safe-area-inset-top) + 6.5rem))",
        }}
      >
        <section
          className="panel"
          aria-label={t("investPortfolio")}
        >
          <div className="panel-head flex items-baseline justify-between gap-2 !px-2.5 !py-1.5">
            <p className="eyebrow">{t("investPortfolio")}</p>
            <p className="font-mono text-[11px] font-semibold tabular-nums text-[color:var(--accent)]">
              {t("homeAssetTotal")}{" "}
              {formatDurationSeconds(totalWealth, locale)}
            </p>
          </div>
          <div className="grid grid-cols-4 gap-px bg-[color:var(--line)]">
            {(
              [
                ["investCashLife", cashT, false],
                ["investMarkValue", markValue, false],
                ["investHourlyIncome", hourlyIncome, true],
                ["investUnrealized", unrealizedTotal, true],
              ] as const
            ).map(([key, value, signed]) => (
              <div
                key={key}
                className="bg-[color:var(--market-panel)] px-1.5 py-1.5"
              >
                <p className="truncate text-[9px] uppercase tracking-[0.1em] text-[color:var(--muted)]">
                  {t(key)}
                </p>
                <p
                  className={`mt-0.5 truncate font-mono text-[11px] font-semibold tabular-nums ${
                    signed ? pnlTone(value) : "text-[color:var(--ink)]"
                  }`}
                >
                  {formatDurationSeconds(value, locale, { signed })}
                </p>
              </div>
            ))}
          </div>
        </section>

        <div
          role="tablist"
          aria-label={t("investMarket")}
          className="grid grid-cols-3 gap-1"
        >
          {tabs.map((tab) => {
            const active = genre === tab.id;
            const accent = GENRE_ACCENT[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setGenre(tab.id)}
                className="relative min-h-10 overflow-hidden px-1 text-center text-[13px] font-semibold tracking-wide transition active:scale-[0.98]"
                style={
                  active
                    ? {
                        background: accent.accent,
                        color: "var(--death-ink)",
                      }
                    : {
                        background: accent.wash,
                        color: accent.accent,
                        border: `1px solid ${accent.accent}33`,
                      }
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-[color:var(--muted)]">
        {t("investDividendHint")}
      </p>

      {/* Dense asset cards — expand one for buy/sell */}
      <ul className="space-y-2.5">
        {visiblePrices.map((row) => {
          const active = row.assetId === expanded;
          const flavor = ASSET_FLAVOR[row.assetId];
          const series = histories[row.assetId] ?? [];
          const change = seriesChangeRate(series);
          const up = change >= 0;
          const amt = life.holdings[row.assetId] ?? 0;
          const value = amt * row.priceInT;
          const pnl = unrealizedPnl(
            amt,
            costBasis[row.assetId] ?? 0,
            row.priceInT
          );
          const divT = estimateDividendT(row.assetId, amt, row.priceInT);
          const owns = amt > 0;
          const rowEstCost =
            active && amount > 0 && Number.isFinite(amount)
              ? buyCostT(amount, row.priceInT)
              : 0;
          const rowEstProceeds =
            active && amount > 0 && Number.isFinite(amount)
              ? sellProceedsT(amount, row.priceInT)
              : 0;

          return (
            <li key={row.assetId}>
              <div
                className="overflow-hidden border transition"
                style={{
                  borderColor: active ? flavor.accent : "var(--line)",
                  outline: active ? `1px solid ${flavor.accent}` : "none",
                  outlineOffset: 0,
                  background: "var(--market-panel)",
                }}
              >
                <button
                  type="button"
                  onClick={() => selectAsset(row.assetId)}
                  className="w-full text-left"
                  aria-expanded={active}
                >
                  <div
                    className="flex items-stretch gap-0"
                    style={{ background: flavor.wash }}
                  >
                    <div
                      className="flex w-12 shrink-0 items-center justify-center font-display text-xl text-[color:var(--death-ink)]"
                      style={{ background: flavor.accent }}
                      aria-hidden
                    >
                      {flavor.glyph}
                    </div>
                    <div className="min-w-0 flex-1 px-3 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                              {ASSET_META[row.assetId].symbol}
                            </span>
                            {owns ? (
                              <span
                                className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[color:var(--death-ink)]"
                                style={{ background: flavor.accent }}
                              >
                                {t("investOwned")}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 truncate text-sm font-semibold text-[color:var(--ink)]">
                            {t(assetMessageKey(row.assetId))}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-[color:var(--muted)]">
                            {t(flavor.tagKey)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono text-xl font-semibold tabular-nums leading-none text-[color:var(--ink)]">
                            {formatPrice(row.priceInT)}
                          </p>
                          <p
                            className={`mt-1 font-mono text-[11px] tabular-nums ${
                              up
                                ? "text-[color:var(--gain)]"
                                : "text-[color:var(--danger)]"
                            }`}
                          >
                            {t("investChange")} {formatPnlRate(change)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {!active ? (
                    <>
                      <div
                        className={`px-3 pt-2 ${
                          up
                            ? "text-[color:var(--gain)]"
                            : "text-[color:var(--danger)]"
                        }`}
                      >
                        <Sparkline values={series} height={32} />
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 px-3 py-2 font-mono text-[11px] tabular-nums">
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investHeld")}
                          </span>
                          <span className="text-[color:var(--ink)]">
                            {formatPrice(amt)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investPnl")}
                          </span>
                          <span className={pnlTone(pnl.amountT)}>
                            {owns ? formatPnlRate(pnl.rate) : "—"}
                          </span>
                        </div>
                      </div>
                      <p className="border-t border-[color:var(--line)] bg-[color:var(--market-inset)] px-3 py-1.5 text-center text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]">
                        {t("investTapToExpand")}
                      </p>
                    </>
                  ) : null}
                </button>

                {active ? (
                    <div className="border-t border-[color:var(--line)]">
                      <div
                        className={`px-3 pt-3 ${
                          up
                            ? "text-[color:var(--gain)]"
                            : "text-[color:var(--danger)]"
                        }`}
                      >
                        <p className="mb-1 text-[10px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                          {t("investChartLabel")}
                        </p>
                        <Sparkline values={series} height={48} />
                      </div>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 px-3 py-2.5 font-mono text-[11px] tabular-nums">
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investHeld")}
                          </span>
                          <span className="text-[color:var(--ink)]">
                            {formatPrice(amt)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investValue")}
                          </span>
                          <span className="text-[color:var(--ink)]">
                            {formatDurationSeconds(value, locale)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investAvgCost")}
                          </span>
                          <span className="text-[color:var(--ink)]">
                            {owns
                              ? formatPrice(costBasis[row.assetId] ?? 0)
                              : "—"}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investPnl")}
                          </span>
                          <span className={pnlTone(pnl.amountT)}>
                            {owns
                              ? `${formatDurationSeconds(pnl.amountT, locale, { signed: true })} (${formatPnlRate(pnl.rate)})`
                              : "—"}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 col-span-2">
                          <span className="text-[color:var(--muted)]">
                            {t("investDivPerHour")}
                          </span>
                          <span
                            className={
                              divT > 0
                                ? "text-[color:var(--gain)]"
                                : "text-[color:var(--muted)]"
                            }
                          >
                            {divT > 0
                              ? `+${formatDurationSeconds(divT, locale)}`
                              : t("investNoDiv")}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-3 border-t border-[color:var(--line)] px-3 py-3">
                        <div className="flex items-end justify-between gap-2">
                          <p className="font-mono text-[11px] tabular-nums text-[color:var(--muted)]">
                            {t("investSellable")}{" "}
                            <span className="text-[color:var(--ink)]">
                              {formatPrice(amt)}
                            </span>
                          </p>
                          <p className="font-mono text-[10px] tabular-nums text-[color:var(--muted)]">
                            {t("investBuyMaxHint")}{" "}
                            <span className="text-[color:var(--ink)]">
                              {formatDurationSeconds(
                                maxBuySpendableT(life.remainingTimeT),
                                locale
                              )}
                            </span>
                          </p>
                        </div>
                        <label className="block">
                          <span className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                            {t("investAmount")}
                          </span>
                          <div className="mt-1.5 flex gap-2">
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
                              className="block min-h-11 min-w-0 flex-1 border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-3 py-2.5 font-mono text-base text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
                            />
                            <button
                              type="button"
                              disabled={life.isDead || busy || amt <= 0}
                              onClick={() => setMaxSell(amt)}
                              className="shrink-0 border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
                              aria-label={t("investMaxSell")}
                            >
                              {t("investMaxSell")}
                            </button>
                          </div>
                        </label>
                        <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-[color:var(--muted)]">
                          <p>
                            {t("investCost")}{" "}
                            <span className="text-[color:var(--ink)]">
                              {formatDurationSeconds(rowEstCost, locale)}
                            </span>
                          </p>
                          <p className="text-right">
                            {t("investProceeds")}{" "}
                            <span className="text-[color:var(--ink)]">
                              {formatDurationSeconds(rowEstProceeds, locale)}
                            </span>
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={
                              life.isDead ||
                              busy ||
                              maxBuyAmount(
                                life.remainingTimeT,
                                row.priceInT
                              ) <= 0
                            }
                            onClick={() => requestTrade("buy")}
                            className="min-h-12 border border-[color:var(--accent)] bg-[color:var(--accent)] px-3 py-3 text-sm font-semibold text-[color:var(--death-ink)] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {t("investQuickBuy")}
                          </button>
                          <button
                            type="button"
                            disabled={life.isDead || busy || amt <= 0}
                            onClick={() => requestTrade("sell")}
                            className="min-h-12 border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-3 py-3 text-sm font-semibold text-[color:var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {t("investQuickSell")}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectAsset(row.assetId)}
                          className="w-full py-2 text-center text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]"
                        >
                          {t("investCollapse")}
                        </button>
                      </div>
                    </div>
                  ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {flash ? (
        <p
          className="border border-[color:var(--line)] bg-[color:var(--market-panel)] px-3 py-2 font-mono text-sm text-[color:var(--gain)]"
          role="status"
        >
          {flash}
        </p>
      ) : null}
      {tradeError ? (
        <p
          className="border border-[color:var(--danger)]/40 bg-[color:var(--danger)]/10 px-3 py-2 text-sm text-[color:var(--danger)]"
          role="alert"
        >
          {tradeError}
        </p>
      ) : null}

      <p className="text-[10px] leading-relaxed text-[color:var(--muted)]">
        {state.tradeNote} · {t("investRankingsViaHome")}
      </p>

      {pending && activeId != null ? (
        <TradeConfirmModal
          side={pending.side}
          amount={pending.amount}
          assetLabel={t(assetMessageKey(activeId))}
          priceLabel={formatPrice(price)}
          deltaLabel={formatDeltaSeconds(
            pending.side === "buy"
              ? -pending.costOrProceeds
              : pending.costOrProceeds,
            locale
          )}
          remainingAfterLabel={formatCountdownClock(
            Math.max(
              0,
              (life.remainingTimeT +
                (pending.side === "buy"
                  ? -pending.costOrProceeds
                  : pending.costOrProceeds)) *
                1_000
            )
          )}
          busy={busy}
          onConfirm={() => void confirmTrade()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}

export default InvestPanel;
