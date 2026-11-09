"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { Sparkline } from "@/components/Sparkline";
import type { MarketResponse, TradeResponse } from "@/lib/marketApi";
import { tickMockPrices, type MarketPriceRow } from "@/lib/mockMarket";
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
  const tradeRef = useRef<HTMLElement | null>(null);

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
  const selectedPnl = unrealizedPnl(held, costBasis[selected] ?? 0, price);
  const selectedDiv = estimateDividendT(selected, held, price);
  const selectedFlavor = ASSET_FLAVOR[selected];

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
    setSelected(id);
    setPending(null);
    queueMicrotask(() => {
      tradeRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  return (
    <div className="space-y-4">
      {/* Portfolio strip — game market summary */}
      <section
        className="overflow-hidden border border-[color:var(--line)] bg-[color:var(--market-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]"
        aria-label={t("investPortfolio")}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[color:var(--line)] bg-[color:var(--market-inset)] px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--muted)]">
            {t("investPortfolio")}
          </p>
          <p className="font-mono text-[10px] text-[color:var(--muted)]">
            {t("investMode")}{" "}
            {state.mode === "mock" ? t("modeMock") : t("modeLive")}
            {state.mode === "mock" ? t("investMockTick") : ""}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-px bg-[color:var(--line)]">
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
              className="bg-[color:var(--market-panel)] px-3 py-2.5"
            >
              <p className="text-[10px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                {t(key)}
              </p>
              <p
                className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                  signed ? pnlTone(value) : "text-[color:var(--ink)]"
                }`}
              >
                {formatDurationSeconds(value, locale, { signed })}
              </p>
            </div>
          ))}
        </div>
        <div className="flex items-baseline justify-between gap-2 px-3 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]">
            {t("homeAssetTotal")}
          </span>
          <span className="font-mono text-base font-semibold tabular-nums text-[color:var(--accent)]">
            {formatDurationSeconds(totalWealth, locale)}
          </span>
        </div>
      </section>

      {/* Genre tabs */}
      <div
        className="grid grid-cols-3 gap-1"
        role="tablist"
        aria-label={t("investMarket")}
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
              className="min-h-11 px-1 text-center text-[13px] font-semibold tracking-wide transition"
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

      <p className="text-[11px] leading-relaxed text-[color:var(--muted)]">
        {t("investDividendHint")}
      </p>

      {/* Dense asset cards */}
      <ul className="space-y-3">
        {visiblePrices.map((row) => {
          const active = row.assetId === selected;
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

          return (
            <li key={row.assetId}>
              <button
                type="button"
                onClick={() => selectAsset(row.assetId)}
                className="w-full overflow-hidden border text-left transition"
                style={{
                  borderColor: active ? flavor.accent : "var(--line)",
                  boxShadow: active
                    ? `0 0 0 1px ${flavor.accent}`
                    : "none",
                  background: "var(--market-panel)",
                }}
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

                <div
                  className={`px-3 pt-2 ${
                    up
                      ? "text-[color:var(--gain)]"
                      : "text-[color:var(--danger)]"
                  }`}
                >
                  <Sparkline values={series} height={36} />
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
                      {t("investPnl")}
                    </span>
                    <span className={pnlTone(pnl.amountT)}>
                      {owns
                        ? `${formatDurationSeconds(pnl.amountT, locale, { signed: true })} (${formatPnlRate(pnl.rate)})`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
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

                {active ? (
                  <p className="border-t border-[color:var(--line)] bg-[color:var(--market-inset)] px-3 py-1.5 text-center text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]">
                    {t("investSelectTrade")} ↓
                  </p>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {/* Trade desk — denser, tied to selection */}
      <section
        ref={tradeRef}
        className="overflow-hidden border border-[color:var(--line)] bg-[color:var(--market-panel)]"
        style={{ borderTopColor: selectedFlavor.accent, borderTopWidth: 3 }}
      >
        <div
          className="flex items-center gap-2 px-3 py-2.5"
          style={{ background: selectedFlavor.wash }}
        >
          <span
            className="flex h-8 w-8 items-center justify-center font-display text-sm text-[color:var(--death-ink)]"
            style={{ background: selectedFlavor.accent }}
          >
            {selectedFlavor.glyph}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
              {t("investTradeDesk")}
            </p>
            <p className="truncate text-sm font-semibold text-[color:var(--ink)]">
              {t(assetMessageKey(selected))} · {ASSET_META[selected].symbol}
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-lg font-semibold tabular-nums text-[color:var(--ink)]">
              {formatPrice(price)}
            </p>
            <p className="text-[10px] text-[color:var(--muted)]">
              {t("investPriceUnit")}
            </p>
          </div>
        </div>

        <div
          className={`px-3 pt-2 ${
            selectedUp
              ? "text-[color:var(--gain)]"
              : "text-[color:var(--danger)]"
          }`}
        >
          <p className="mb-1 text-[10px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
            {t("investChartLabel")}
          </p>
          <Sparkline values={selectedHistory} height={52} />
        </div>

        <div className="grid grid-cols-3 gap-px border-y border-[color:var(--line)] bg-[color:var(--line)]">
          <div className="bg-[color:var(--market-panel)] px-2 py-2">
            <p className="text-[9px] uppercase tracking-[0.12em] text-[color:var(--muted)]">
              {t("investHeld")}
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-[color:var(--ink)]">
              {formatPrice(held)}
            </p>
          </div>
          <div className="bg-[color:var(--market-panel)] px-2 py-2">
            <p className="text-[9px] uppercase tracking-[0.12em] text-[color:var(--muted)]">
              {t("investAvgCost")}
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-[color:var(--ink)]">
              {held > 0 ? formatPrice(costBasis[selected] ?? 0) : "—"}
            </p>
          </div>
          <div className="bg-[color:var(--market-panel)] px-2 py-2">
            <p className="text-[9px] uppercase tracking-[0.12em] text-[color:var(--muted)]">
              {t("investPnl")}
            </p>
            <p
              className={`mt-0.5 font-mono text-sm tabular-nums ${pnlTone(selectedPnl.amountT)}`}
            >
              {held > 0 ? formatPnlRate(selectedPnl.rate) : "—"}
            </p>
          </div>
        </div>

        {held > 0 ? (
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-xs">
            <span className={pnlTone(selectedPnl.amountT)}>
              {t("investUnrealized")}{" "}
              {formatDurationSeconds(selectedPnl.amountT, locale, {
                signed: true,
              })}
            </span>
            <span
              className={
                selectedDiv > 0
                  ? "text-[color:var(--gain)]"
                  : "text-[color:var(--muted)]"
              }
            >
              {t("investDivPerHour")}{" "}
              {selectedDiv > 0
                ? `+${formatDurationSeconds(selectedDiv, locale)}`
                : t("investNoDiv")}
            </span>
          </div>
        ) : null}

        <div className="space-y-3 px-3 py-3">
          <label className="block">
            <span className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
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
              className="mt-1.5 block w-full min-h-11 border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-3 py-2.5 font-mono text-base text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-[color:var(--muted)]">
            <p>
              {t("investCost")}{" "}
              <span className="text-[color:var(--ink)]">
                {formatDurationSeconds(estCost, locale)}
              </span>
            </p>
            <p className="text-right">
              {t("investProceeds")}{" "}
              <span className="text-[color:var(--ink)]">
                {formatDurationSeconds(estProceeds, locale)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={life.isDead || busy}
              onClick={() => requestTrade("buy")}
              className="min-h-12 border border-[color:var(--accent)] bg-[color:var(--accent)] px-3 py-3 text-sm font-semibold text-[color:var(--death-ink)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("investQuickBuy")}
            </button>
            <button
              type="button"
              disabled={life.isDead || busy || held <= 0}
              onClick={() => requestTrade("sell")}
              className="min-h-12 border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-3 py-3 text-sm font-semibold text-[color:var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("investQuickSell")}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {pending ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-2 border-t border-[color:var(--accent)]/40 bg-[color:var(--accent)]/8 px-3 py-3"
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
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmTrade()}
                  className="min-h-11 border border-[color:var(--accent)] bg-[color:var(--accent)] px-3 py-2 text-sm font-semibold text-[color:var(--death-ink)] disabled:opacity-50"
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
                  className="min-h-11 px-3 py-2 text-sm text-[color:var(--muted)]"
                >
                  {t("investCancel")}
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {flash ? (
          <p
            className="border-t border-[color:var(--line)] px-3 py-2 font-mono text-sm text-[color:var(--gain)]"
            role="status"
          >
            {flash}
          </p>
        ) : null}
        {tradeError ? (
          <p
            className="border-t border-[color:var(--line)] px-3 py-2 text-sm text-[color:var(--danger)]"
            role="alert"
          >
            {tradeError}
          </p>
        ) : null}

        <p className="border-t border-[color:var(--line)] px-3 py-2 text-[10px] leading-relaxed text-[color:var(--muted)]">
          {state.tradeNote} · {t("investRankingsViaHome")}
        </p>
      </section>
    </div>
  );
}

export default InvestPanel;
