"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { AssetMark } from "@/components/AssetMark";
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
  INVEST_CHANGE_WINDOW_POINTS,
  seriesChangeRate,
  type UncertaintyBand,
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
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import {
  FUTURE_EYE_TIP_Z,
  applyFutureEyeLifePenalty,
  getInventoryCount,
  isTimePactActive,
  readActiveBuffs,
  readFutureEyeTip,
  resolveFutureEyeTip,
  useFutureEye,
  type FutureEyeTip,
} from "@/lib/inventory";

export type InvestPanelProps = {
  accessToken?: string;
  /** False while Invest pane is keep-alive-hidden — pause mock ticks. */
  active?: boolean;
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
  // Seed a full 30m window so % is meaningful on first paint.
  const points = INVEST_CHANGE_WINDOW_POINTS;
  for (const row of prices) {
    out[row.assetId] = generateMockHistory(
      row.assetId,
      row.priceInT,
      points
    );
  }
  return out;
}

function appendHistories(
  prev: HistoryMap,
  prices: MarketPriceRow[],
  maxPoints = INVEST_CHANGE_WINDOW_POINTS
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

function uncertaintyLabelKey(
  band: UncertaintyBand
): "investUncertaintyLow" | "investUncertaintyMid" | "investUncertaintyHigh" {
  if (band === "low") return "investUncertaintyLow";
  if (band === "high") return "investUncertaintyHigh";
  return "investUncertaintyMid";
}

const PUSH_EASE = [0.32, 0.72, 0, 1] as const;

export function InvestPanel({ accessToken, active = true }: InvestPanelProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const pathname = usePathname();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [genre, setGenre] = useState<InvestGenre>("stocks");
  /** Detail stack — null = compact list. */
  const [selected, setSelected] = useState<AssetId | null>(null);
  const [amountStr, setAmountStr] = useState("1");
  /** When true, qty re-snaps to buy MAX on the 6s mock price tick (not 1Hz life). */
  const followMaxBuyRef = useRef(false);
  const selectedRef = useRef<AssetId | null>(null);
  selectedRef.current = selected;
  const amountStrRef = useRef(amountStr);
  amountStrRef.current = amountStr;
  const lifeTForQtyRef = useRef(life.remainingTimeT);
  lifeTForQtyRef.current = life.remainingTimeT;
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingTrade | null>(null);
  const [confirmEnabled, setConfirmEnabled] = useState(true);
  const [histories, setHistories] = useState<HistoryMap>({} as HistoryMap);
  const [costBasis, setCostBasis] = useState<CostBasisMap>(() =>
    typeof window === "undefined" ? ({} as CostBasisMap) : readCostBasis()
  );
  const [eyeTip, setEyeTip] = useState<FutureEyeTip | null>(null);
  const [eyeCount, setEyeCount] = useState(0);
  const [pactLeftSec, setPactLeftSec] = useState(0);
  const [buffNote, setBuffNote] = useState<string | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dividendRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const swipeX = useRef<number | null>(null);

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

  // Sync 未来の目 tip + 時を削る契約 countdown while Invest is active.
  useEffect(() => {
    if (!active) return;
    const sync = () => {
      setEyeTip(readFutureEyeTip());
      setEyeCount(getInventoryCount("future_eye"));
      const buffs = readActiveBuffs();
      if (buffs.timePactUntilMs != null && buffs.timePactUntilMs > Date.now()) {
        setPactLeftSec(
          Math.max(0, Math.ceil((buffs.timePactUntilMs - Date.now()) / 1000))
        );
      } else {
        setPactLeftSec(0);
      }
    };
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  useEffect(() => {
    if (selected != null && !genreAssets.includes(selected)) {
      setSelected(null);
      setPending(null);
    }
  }, [genre, genreAssets, selected]);

  // Leaving Invest via bottom tabs pops detail so return lands on the list.
  useEffect(() => {
    if (!pathname.startsWith("/invest") && selected != null) {
      setSelected(null);
      setPending(null);
    }
  }, [pathname, selected]);

  // Tab → Invest default: close asset detail / confirm.
  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "invest") return;
      setSelected(null);
      setPending(null);
      setTradeError(null);
      setFlash(null);
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, []);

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
    if (mode !== "mock" || !active) {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
      return;
    }

    tickRef.current = setInterval(() => {
      setState((prev) => {
        if (prev.status !== "ready" || prev.mode !== "mock") return prev;
        const tip = readFutureEyeTip();
        const dtMult = isTimePactActive() ? 2 : 1;
        const prices = tickMockPrices(prev.prices, new Date(), Math.random, {
          dtMult,
          tip: tip
            ? {
                assetId: tip.assetId,
                direction: tip.direction,
                z: FUTURE_EYE_TIP_Z,
              }
            : null,
        });
        setHistories((h) => appendHistories(h, prices));

        // Qty follow-max: refresh on chart cadence (6s), never on 1Hz life tick.
        if (followMaxBuyRef.current) {
          const id = selectedRef.current;
          const row = id ? prices.find((p) => p.assetId === id) : undefined;
          if (row) {
            const qty = maxBuyAmount(lifeTForQtyRef.current, row.priceInT);
            const next = String(Math.max(0, Math.floor(qty)));
            if (next !== amountStrRef.current) {
              queueMicrotask(() => setAmountStr(next));
            }
          }
        }

        if (tip) {
          const held =
            Number(
              holdingsRef.current[tip.assetId as AssetId] ?? 0
            ) || 0;
          const result = resolveFutureEyeTip({ tip, heldAmount: held });
          setEyeTip(null);
          setEyeCount(getInventoryCount("future_eye"));
          if (result.successBonusT > 0) {
            adjustLifeRef.current(result.successBonusT);
            setBuffNote(
              // locale-aware format applied via flash path below
              `BONUS:${result.successBonusT}`
            );
          }
          if (result.caught) {
            if (result.penalty === "life") {
              const hit = applyFutureEyeLifePenalty();
              adjustLifeRef.current(-hit);
              setBuffNote(`CAUGHT_LIFE:${hit}`);
            } else if (result.penalty === "wage") {
              setBuffNote("CAUGHT_WAGE");
            }
          }
        }

        return { ...prev, prices };
      });
    }, 6_000);

    return () => {
      if (tickRef.current) {
        clearInterval(tickRef.current);
        tickRef.current = null;
      }
    };
  }, [mode, active]);

  const holdingsRef = useRef(life.holdings);
  holdingsRef.current = life.holdings;
  const isDeadRef = useRef(life.isDead);
  isDeadRef.current = life.isDead;
  const adjustLifeRef = useRef(life.adjustLifeSeconds);
  adjustLifeRef.current = life.adjustLifeSeconds;

  useEffect(() => {
    // Dividends still accrue while Invest is hidden — only skip UI flash spam
    // by keeping the payer alive; mock price ticks already pause when inactive.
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
            if (active) {
              setFlash(
                t("investDividendFlash", {
                  amount: formatDurationSeconds(payout, locale),
                })
              );
            }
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
  }, [state.status, locale, t, active]);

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
    if (state.status !== "ready" || selected == null) return;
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
    if (side === "sell") {
      const held = life.holdings[selected] ?? 0;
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
      void executeTrade(selected, side, amount);
      return;
    }
    setPending({ side, amount, costOrProceeds });
  }

  function applyQty(next: number, opts?: { followMaxBuy?: boolean }) {
    const rounded = Math.max(0, Math.floor(Number(next) || 0));
    followMaxBuyRef.current = opts?.followMaxBuy === true;
    setAmountStr(String(rounded));
    setPending(null);
    setTradeError(null);
  }

  function setMaxBuyQty(priceInT: number) {
    const qty = maxBuyAmount(life.remainingTimeT, priceInT);
    if (!(qty > 0)) return;
    applyQty(qty, { followMaxBuy: true });
  }

  function setMaxSellQty(held: number) {
    // Always understandable: 0 holdings → qty 0 (sell stays disabled by rules).
    applyQty(held > 0 ? held : 0);
  }

  /** Thumb steppers: ±1 integer lots, clamped to buy-cap / held max. */
  function nudgeAmount(delta: number, priceInT: number, held: number) {
    const cur = Number(amountStr);
    const base = Number.isFinite(cur) && cur > 0 ? Math.floor(cur) : 0;
    const buyMax = maxBuyAmount(life.remainingTimeT, priceInT);
    const hardMax = Math.max(buyMax, Math.floor(held), 0);
    let next = base + delta;
    if (next < 1) next = delta < 0 ? 1 : Math.min(1, hardMax || 1);
    if (hardMax > 0) next = Math.min(next, hardMax);
    if (!(next > 0)) next = 1;
    applyQty(next);
  }

  async function confirmTrade() {
    if (!pending || selected == null) return;
    await executeTrade(selected, pending.side, pending.amount);
  }

  function openDetail(id: AssetId) {
    unlockGameAudio();
    playGameSfx("uiSoft");
    setSelected(id);
    setPending(null);
    setTradeError(null);
    followMaxBuyRef.current = false;
    setAmountStr("1");
    queueMicrotask(() => {
      const pane = rootRef.current?.closest("[data-main-tab='invest']");
      if (pane instanceof HTMLElement) pane.scrollTop = 0;
    });
  }

  function closeDetail() {
    unlockGameAudio();
    playGameSfx("tabSwitch");
    setSelected(null);
    setPending(null);
    setTradeError(null);
  }

  function onDetailTouchStart(e: ReactTouchEvent) {
    const x = e.touches[0]?.clientX ?? 0;
    swipeX.current = x < 28 ? x : null;
  }

  function onDetailTouchMove(e: ReactTouchEvent) {
    if (swipeX.current == null) return;
    const x = e.touches[0]?.clientX ?? 0;
    if (x - swipeX.current > 72) {
      swipeX.current = null;
      closeDetail();
    }
  }

  function onDetailTouchEnd() {
    swipeX.current = null;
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
  const activeId = selected;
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

  const detailRow =
    activeId != null
      ? state.prices.find((p) => p.assetId === activeId)
      : undefined;
  const detailFlavor = activeId != null ? ASSET_FLAVOR[activeId] : null;
  const detailSeries =
    activeId != null ? (histories[activeId] ?? []) : [];
  const detailChange = seriesChangeRate(detailSeries);
  const detailAmt = activeId != null ? (life.holdings[activeId] ?? 0) : 0;
  const detailPnl =
    activeId != null && detailRow
      ? unrealizedPnl(
          detailAmt,
          costBasis[activeId] ?? 0,
          detailRow.priceInT
        )
      : null;
  const detailDiv =
    activeId != null && detailRow
      ? estimateDividendT(activeId, detailAmt, detailRow.priceInT)
      : 0;
  const estCost =
    activeId != null && amount > 0 && Number.isFinite(amount) && detailRow
      ? buyCostT(amount, detailRow.priceInT)
      : 0;
  const estProceeds =
    activeId != null && amount > 0 && Number.isFinite(amount) && detailRow
      ? sellProceedsT(amount, detailRow.priceInT)
      : 0;
  const detailBuyMaxQty = detailRow
    ? maxBuyAmount(life.remainingTimeT, detailRow.priceInT)
    : 0;
  const qtyHardMax = Math.max(detailBuyMaxQty, detailAmt, 0);
  const qtyCurrent = Number(amountStr);

  return (
    <div
      ref={rootRef}
      className="relative min-h-0 flex-1 overflow-hidden"
      data-invest-view={selected == null ? "list" : "detail"}
    >
      <AnimatePresence initial={false}>
        {selected == null ? (
          <motion.div
            key="list"
            initial={{ x: -36, opacity: 0.85 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -56, opacity: 0.55 }}
            transition={{ duration: 0.3, ease: PUSH_EASE }}
            className="absolute inset-0 overflow-y-auto overscroll-contain pb-2"
          >
            <div className="relative mb-2 flex items-end justify-between gap-2">
              <div>
                <p className="eyebrow">{t("investMarket")}</p>
                <p className="font-display text-3xl tracking-[0.05em] text-[color:var(--ink)]">
                  {t("investTitle")}
                </p>
              </div>
              <p className="max-w-[9.5rem] truncate text-right font-prestige text-[11px] leading-snug text-[color:var(--ink)]/80">
                {t("investHeadline")}
              </p>
            </div>

            {pactLeftSec > 0 ? (
              <div
                role="status"
                className="mb-2 border border-violet-400/50 bg-violet-500/15 px-2.5 py-2"
              >
                <p className="text-[12px] font-bold tracking-wide text-violet-200">
                  {t("investTimePactActive")}
                </p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-violet-100/90">
                  {t("investTimePactLeft", { sec: pactLeftSec })}
                </p>
              </div>
            ) : null}

            {eyeTip ? (
              <div
                role="status"
                className="mb-2 border border-cyan-400/50 bg-cyan-400/10 px-2.5 py-2"
              >
                <p className="text-[12px] font-bold text-cyan-100">
                  {t("investFutureEyeArmed", {
                    asset: t(assetMessageKey(eyeTip.assetId)),
                    dir: t(
                      eyeTip.direction === 1
                        ? "investFutureEyeUp"
                        : "investFutureEyeDown"
                    ),
                  })}
                </p>
              </div>
            ) : eyeCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  unlockGameAudio();
                  const tip = useFutureEye();
                  if (!tip) return;
                  playGameSfx("uiSoft");
                  setEyeTip(tip);
                  setEyeCount(getInventoryCount("future_eye"));
                }}
                className="mb-2 min-h-10 w-full border border-cyan-400/45 bg-cyan-400/10 text-[12px] font-bold tracking-wide text-cyan-100"
              >
                {t("investFutureEyeUse")} · ×{eyeCount}
              </button>
            ) : null}

            {buffNote ? (
              <p
                role="status"
                className={`mb-2 text-center text-[12px] font-semibold ${
                  buffNote.startsWith("CAUGHT")
                    ? "text-[color:var(--danger)]"
                    : "text-[color:var(--gain)]"
                }`}
              >
                {buffNote.startsWith("BONUS:")
                  ? t("investFutureEyeBonus", {
                      amount: formatDurationSeconds(
                        Number(buffNote.slice(6)) || 0,
                        locale
                      ),
                    })
                  : buffNote.startsWith("CAUGHT_LIFE:")
                    ? t("investFutureEyeCaughtLife", {
                        amount: formatDurationSeconds(
                          Number(buffNote.slice(12)) || 0,
                          locale
                        ),
                      })
                    : buffNote === "CAUGHT_WAGE"
                      ? t("investFutureEyeCaughtWage")
                      : buffNote}
              </p>
            ) : null}

            <section
              className="panel mb-2"
              aria-label={t("investPortfolio")}
            >
              <div className="panel-head flex items-baseline justify-between gap-2 !px-2 !py-1">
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
                    className="bg-[color:var(--market-panel)] px-1 py-1"
                  >
                    <p className="truncate text-[8px] uppercase tracking-[0.1em] text-[color:var(--muted)]">
                      {t(key)}
                    </p>
                    <p
                      className={`mt-0.5 truncate font-mono text-[10px] font-semibold tabular-nums ${
                        signed ? pnlTone(value) : "text-[color:var(--ink)]"
                      }`}
                    >
                      {formatDurationSeconds(value, locale, { signed })}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <div className="chrome-glass sticky top-0 z-30 -mx-3 border-b border-[color:var(--line)] px-3 py-1 sm:-mx-4 sm:px-4">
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
                      className="relative min-h-9 overflow-hidden px-1 text-center text-[12px] font-semibold tracking-wide transition active:scale-[0.98]"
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

            {/* Extreme density: ~3 rows visible in the phone frame list band. */}
            <ul className="mt-2 divide-y divide-[color:var(--line)] border border-[color:var(--line)] bg-[color:var(--market-panel)]">
              {visiblePrices.map((row) => {
                const flavor = ASSET_FLAVOR[row.assetId];
                const series = histories[row.assetId] ?? [];
                const change = seriesChangeRate(series);
                const up = change >= 0;
                const amt = life.holdings[row.assetId] ?? 0;
                const owns = amt > 0;

                return (
                  <li key={row.assetId}>
                    <button
                      type="button"
                      onClick={() => openDetail(row.assetId)}
                      aria-label={
                        owns
                          ? `${t(assetMessageKey(row.assetId))} · ${t("investOwned")}`
                          : t(assetMessageKey(row.assetId))
                      }
                      className="flex w-full items-center gap-2 py-1.5 pl-2 pr-2 text-left transition active:bg-[color:var(--market-inset)]"
                      style={{
                        background: flavor.wash,
                        // Owned = left accent bar only — never a badge beside the name.
                        boxShadow: owns
                          ? `inset 3px 0 0 ${flavor.accent}`
                          : undefined,
                      }}
                    >
                      <AssetMark assetId={row.assetId} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold leading-tight text-[color:var(--ink)]">
                          {t(assetMessageKey(row.assetId))}
                        </span>
                        <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-[color:var(--muted)]">
                          {ASSET_META[row.assetId].symbol}
                        </span>
                      </span>
                      <span className="flex w-[3.25rem] shrink-0 flex-col items-stretch gap-0.5">
                        <span
                          className={
                            up
                              ? "text-[color:var(--gain)]"
                              : "text-[color:var(--danger)]"
                          }
                        >
                          <Sparkline values={series.slice(-16)} height={20} />
                        </span>
                        {owns ? (
                          <span
                            className="text-center text-[8px] font-bold tracking-wider text-[color:var(--death-ink)]"
                            style={{ background: flavor.accent }}
                          >
                            {t("investOwned")}
                          </span>
                        ) : (
                          <span className="h-[12px]" aria-hidden />
                        )}
                      </span>
                      <span className="w-[3.6rem] shrink-0 text-right">
                        <span className="block font-mono text-[13px] font-semibold tabular-nums leading-none text-[color:var(--ink)]">
                          {formatPrice(row.priceInT)}
                        </span>
                        <span
                          className={`mt-0.5 block font-mono text-[10px] tabular-nums ${
                            up
                              ? "text-[color:var(--gain)]"
                              : "text-[color:var(--danger)]"
                          }`}
                        >
                          {formatPnlRate(change)}
                          {t("investChangeWindow")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {flash ? (
              <p
                className="mt-2 border border-[color:var(--line)] bg-[color:var(--market-panel)] px-3 py-2 font-mono text-sm text-[color:var(--gain)]"
                role="status"
              >
                {flash}
              </p>
            ) : null}

            <p className="mt-2 text-[10px] leading-relaxed text-[color:var(--muted)]">
              {state.tradeNote}
            </p>
          </motion.div>
        ) : (
          <motion.div
            key="detail"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.34, ease: PUSH_EASE }}
            className="absolute inset-0 flex flex-col gap-1.5 overflow-hidden"
            onTouchStart={onDetailTouchStart}
            onTouchMove={onDetailTouchMove}
            onTouchEnd={onDetailTouchEnd}
          >
            {/* Dense no-scroll sheet — everything fits the phone content band. */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={closeDetail}
                className="flex h-9 w-9 shrink-0 items-center justify-center border border-[color:var(--line)] bg-[color:var(--surface-strong)] text-[color:var(--ink)] transition active:scale-95"
                aria-label={t("investBack")}
              >
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              {activeId ? <AssetMark assetId={activeId} size={30} /> : null}
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-xl leading-none tracking-[0.05em] text-[color:var(--ink)]">
                  {activeId ? t(assetMessageKey(activeId)) : ""}
                </p>
                <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                  {activeId ? ASSET_META[activeId].symbol : ""}
                </p>
              </div>
              {detailRow ? (
                <div className="shrink-0 text-right">
                  <p className="font-mono text-lg font-semibold tabular-nums leading-none text-[color:var(--ink)]">
                    {formatPrice(detailRow.priceInT)}
                  </p>
                  <p
                    className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                      detailChange >= 0
                        ? "text-[color:var(--gain)]"
                        : "text-[color:var(--danger)]"
                    }`}
                  >
                    {formatPnlRate(detailChange)}
                    {t("investChangeWindow")}
                  </p>
                </div>
              ) : null}
            </div>

            <section
              className="shrink-0 border border-[color:var(--line)] bg-[color:var(--market-panel)] px-2.5 py-1.5"
              style={{
                borderColor: detailFlavor?.accent ?? "var(--line)",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]">
                    {t("investOutlook")}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[color:var(--ink)]">
                    {detailFlavor ? t(detailFlavor.outlookKey) : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                    {t("investUncertainty")}
                  </p>
                  <p
                    className="mt-0.5 font-mono text-[12px] font-semibold"
                    style={{ color: detailFlavor?.accent }}
                  >
                    {detailFlavor
                      ? t(uncertaintyLabelKey(detailFlavor.uncertainty))
                      : ""}
                  </p>
                </div>
              </div>
            </section>

            <section className="shrink-0 border border-[color:var(--line)] bg-[color:var(--market-panel)] px-2.5 py-1.5">
              <p className="mb-0.5 text-[9px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
                {t("investDetailChart")}
              </p>
              <div
                className={
                  detailChange >= 0
                    ? "text-[color:var(--gain)]"
                    : "text-[color:var(--danger)]"
                }
              >
                <Sparkline values={detailSeries} height={72} />
              </div>
            </section>

            <section className="grid shrink-0 grid-cols-3 gap-1 border border-[color:var(--line)] bg-[color:var(--market-panel)] px-2 py-1 font-mono text-[10px] tabular-nums">
              <div className="min-w-0">
                <p className="truncate text-[8px] uppercase tracking-[0.1em] text-[color:var(--muted)]">
                  {t("investHeld")}
                </p>
                <p className="truncate text-[color:var(--ink)]">
                  {formatPrice(detailAmt)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="truncate text-[8px] uppercase tracking-[0.1em] text-[color:var(--muted)]">
                  {t("investPnl")}
                </p>
                <p className={`truncate ${pnlTone(detailPnl?.amountT ?? 0)}`}>
                  {detailAmt > 0 && detailPnl
                    ? formatDurationSeconds(detailPnl.amountT, locale, {
                        signed: true,
                      })
                    : "—"}
                </p>
              </div>
              <div className="min-w-0 text-right">
                <p className="truncate text-[8px] uppercase tracking-[0.1em] text-[color:var(--muted)]">
                  {t("investDivPerHour")}
                </p>
                <p
                  className={`truncate ${
                    detailDiv > 0
                      ? "text-[color:var(--gain)]"
                      : "text-[color:var(--muted)]"
                  }`}
                >
                  {detailDiv > 0
                    ? `+${formatDurationSeconds(detailDiv, locale)}`
                    : t("investNoDiv")}
                </p>
              </div>
            </section>

            <section className="shrink-0 space-y-1.5 border border-[color:var(--line)] bg-[color:var(--market-panel)] px-2.5 py-2">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-[color:var(--muted)]">
                <p>
                  {t("investSellable")}{" "}
                  <span className="text-[color:var(--ink)]">
                    {formatPrice(detailAmt)}
                  </span>
                </p>
                <p className="truncate text-right">
                  {t("investBuyMaxHint")}{" "}
                  <span className="text-[color:var(--ink)]">
                    {formatDurationSeconds(
                      maxBuySpendableT(life.remainingTimeT),
                      locale
                    )}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="sr-only" htmlFor="invest-qty">
                  {t("investAmount")}
                </label>
                <button
                  type="button"
                  disabled={
                    life.isDead ||
                    busy ||
                    !detailRow ||
                    !(qtyCurrent > 1)
                  }
                  onClick={() => {
                    if (!detailRow) return;
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    nudgeAmount(-1, detailRow.priceInT, detailAmt);
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center border border-[color:var(--ink)]/40 bg-[color:var(--surface-strong)] font-display text-xl leading-none text-[color:var(--ink)] transition active:scale-[0.96] active:border-[color:var(--accent)] active:text-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="−"
                >
                  −
                </button>
                <input
                  id="invest-qty"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={amountStr}
                  onChange={(e) => {
                    followMaxBuyRef.current = false;
                    const raw = e.target.value;
                    if (raw === "") {
                      setAmountStr("");
                      setPending(null);
                      return;
                    }
                    // Keep digits only while typing; commit as integer.
                    const n = Math.floor(Number(raw));
                    setAmountStr(Number.isFinite(n) ? String(Math.max(0, n)) : "");
                    setPending(null);
                  }}
                  onBlur={() => {
                    const n = Math.floor(Number(amountStr));
                    setAmountStr(Number.isFinite(n) && n > 0 ? String(n) : "1");
                  }}
                  disabled={life.isDead || busy}
                  className="block h-10 min-w-0 flex-1 border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-2 text-center font-mono text-base tabular-nums text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)] [appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  disabled={
                    life.isDead ||
                    busy ||
                    !detailRow ||
                    !(qtyHardMax > 0) ||
                    (Number.isFinite(qtyCurrent) && qtyCurrent >= qtyHardMax)
                  }
                  onClick={() => {
                    if (!detailRow) return;
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    nudgeAmount(1, detailRow.priceInT, detailAmt);
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center border border-[color:var(--accent)]/60 bg-[color:var(--accent)]/15 font-display text-xl leading-none text-[color:var(--accent)] transition active:scale-[0.96] active:bg-[color:var(--accent)]/25 disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="+"
                >
                  +
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={
                    life.isDead || busy || !detailRow || detailBuyMaxQty <= 0
                  }
                  onClick={() => {
                    if (!detailRow) return;
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    setMaxBuyQty(detailRow.priceInT);
                  }}
                  className="h-10 border border-[color:var(--accent)]/55 bg-[color:var(--accent)]/12 px-2 text-[12px] font-bold tracking-wide text-[color:var(--accent)] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("investMaxBuy")}
                </button>
                <button
                  type="button"
                  disabled={life.isDead || busy}
                  onClick={() => {
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    setMaxSellQty(detailAmt);
                  }}
                  className="h-10 border border-[color:var(--ink)]/40 bg-[color:var(--surface-strong)] px-2 text-[12px] font-bold tracking-wide text-[color:var(--ink)] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("investMaxSell")}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10px] text-[color:var(--muted)]">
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
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={
                    life.isDead ||
                    busy ||
                    !detailRow ||
                    maxBuyAmount(life.remainingTimeT, detailRow.priceInT) <= 0
                  }
                  onClick={() => requestTrade("buy")}
                  className="h-10 border border-[color:var(--accent)] bg-[color:var(--accent)] px-2 text-[13px] font-semibold text-[color:var(--death-ink)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("investQuickBuy")}
                </button>
                <button
                  type="button"
                  disabled={life.isDead || busy || detailAmt <= 0}
                  onClick={() => requestTrade("sell")}
                  className="h-10 border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-2 text-[13px] font-semibold text-[color:var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("investQuickSell")}
                </button>
              </div>
            </section>

            {flash || tradeError ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-0 pb-0">
                {flash ? (
                  <p
                    className="border border-[color:var(--line)] bg-[color:var(--market-panel)] px-2 py-1 font-mono text-[11px] text-[color:var(--gain)]"
                    role="status"
                  >
                    {flash}
                  </p>
                ) : null}
                {tradeError ? (
                  <p
                    className="border border-[color:var(--danger)]/40 bg-[color:var(--danger)]/10 px-2 py-1 text-[11px] text-[color:var(--danger)]"
                    role="alert"
                  >
                    {tradeError}
                  </p>
                ) : null}
              </div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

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
