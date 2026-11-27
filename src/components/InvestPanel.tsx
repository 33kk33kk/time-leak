"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { AssetMark } from "@/components/AssetMark";
import { Sparkline } from "@/components/Sparkline";
import { TradeConfirmModal } from "@/components/TradeConfirmModal";
import { haptic } from "@/lib/haptics";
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
import { disarmCrashSnapshot, saveCrashSnapshot } from "@/lib/crashGuard";
import {
  ASSET_FLAVOR,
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
import { applyQuestLife, markDailyQuest } from "@/lib/dailyQuests";
import { markFirstQuest } from "@/lib/firstQuests";
import { peekInvestProfitTax, takeInvestProfitTax } from "@/lib/investTax";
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
  /** Idle-premounted: keep the tree so the first click is not a cold paint. */
  warmed?: boolean;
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
  taxT?: number;
  taxPct?: number;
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

export function InvestPanel({
  accessToken,
  active = true,
  warmed = false,
}: InvestPanelProps) {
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
  const [taxToast, setTaxToast] = useState<string | null>(null);
  const taxToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  useEffect(() => {
    return () => {
      if (taxToastTimer.current) clearTimeout(taxToastTimer.current);
    };
  }, []);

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
    if (!active) return;
    applyQuestLife(markDailyQuest("invest"), life.adjustLifeSeconds);
  }, [active, life.adjustLifeSeconds]);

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
      setTaxToast(null);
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
    if (mode !== "live" || !active) return;
    const poll = async () => {
      const result = await safeFetch("/api/market", {
        method: "GET",
        headers: authHeaders(),
      });
      if (!result.ok) return;
      const data = result.json as MarketResponse;
      if (data.mode !== "live") return;
      life.setHoldings(holdingsFromRows(data.holdings));
      life.syncFromServer({
        remainingTimeT: data.remainingTimeT,
        lastCalculatedAt: data.lastCalculatedAt,
        isDead: data.isDead,
        mode: "live",
      });
      setState((prev) => {
        if (prev.status !== "ready") return prev;
        setHistories((h) => appendHistories(h, data.prices));
        return { ...prev, prices: data.prices, tradeNote: data.tradeNote };
      });
    };
    const id = window.setInterval(() => {
      void poll();
    }, 8_000);
    return () => window.clearInterval(id);
  }, [mode, active, authHeaders, life]);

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
    if (!active) return;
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
    saveCrashSnapshot();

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
      disarmCrashSnapshot();
      return;
    }
    if (!body) {
      setBusy(false);
      disarmCrashSnapshot();
      return;
    }

    if (side === "buy") markFirstQuest("invest");

    const heldBefore = life.holdings[assetId] ?? 0;
    let taxT = 0;
    let taxPct = 0;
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
      const billed = takeInvestProfitTax(realizedT);
      taxT = billed.taxT;
      taxPct = Math.round(billed.topRate * 100);
    }

    const netDelta = body.deltaT - taxT;
    life.adjustLifeSeconds(netDelta);
    life.setHoldings(holdingsFromRows(body.holdings));
    if (taxT > 0) {
      if (taxToastTimer.current) clearTimeout(taxToastTimer.current);
      setTaxToast(
        t("investTaxToast", {
          amount: formatDurationSeconds(taxT, locale),
          pct: String(taxPct),
        })
      );
      taxToastTimer.current = setTimeout(() => setTaxToast(null), 2800);
    }
    setFlash(
      `${side === "buy" ? t("investFlashBuy") : t("investFlashSell")} ${amount} ${t(assetMessageKey(assetId))} · ${formatDeltaSeconds(netDelta, locale)}`
    );
    setPending(null);
    setBusy(false);
    disarmCrashSnapshot();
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

    let taxT = 0;
    let taxPct = 0;
    if (side === "sell") {
      const realizedT = Math.floor(
        (priceRow.priceInT - (costBasis[selected] ?? 0)) * amount
      );
      const peek = peekInvestProfitTax(realizedT);
      taxT = peek.taxT;
      taxPct = Math.round(peek.topRate * 100);
    }

    if (!confirmEnabled) {
      void executeTrade(selected, side, amount);
      return;
    }
    setPending({ side, amount, costOrProceeds, taxT, taxPct });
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

  if (!active && !warmed) {
    return null;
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
  const lastDividendAt = readLastDividendAt();
  const nextDividendWaitMs =
    lastDividendAt == null
      ? DIVIDEND_INTERVAL_MS
      : Math.max(0, lastDividendAt + DIVIDEND_INTERVAL_MS - Date.now());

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
      className="relative min-h-0 flex-1 overflow-hidden overflow-x-hidden"
      data-invest-view={selected == null ? "list" : "detail"}
    >
      {taxToast ? (
        <div className="pointer-events-none absolute inset-x-0 top-2 z-40 flex justify-center px-2">
          <p
            role="status"
            className="tl-toast px-3 py-2 text-center text-[12px] font-semibold text-[color:var(--ink)]"
          >
            {taxToast}
          </p>
        </div>
      ) : null}
      <AnimatePresence initial={false}>
        {selected == null ? (
          <motion.div
            key="list"
            initial={{ opacity: 0.85 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: PUSH_EASE }}
            className="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-2"
          >
            <div className="relative mb-2">
              <p className="font-display text-3xl tracking-[0.05em] text-[color:var(--ink)]">
                {t("investTitle")}
              </p>
              <section
                className="tl-card mt-2 px-3 py-2.5"
                aria-label={t("investHoldings")}
              >
                <p className="eyebrow text-[color:var(--accent)]">
                  {t("investHoldings")}
                </p>
                <p className="mt-0.5 font-display text-2xl tabular-nums tracking-[0.04em] text-[color:var(--ink)]">
                  {formatDurationSeconds(totalWealth, locale)}
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] font-semibold tabular-nums">
                  <p className="min-w-0 truncate text-[color:var(--ink)]/80">
                    {t("investCashLife")}{" "}
                    <span className="text-[color:var(--ink)]">
                      {formatDurationSeconds(cashT, locale)}
                    </span>
                  </p>
                  <p className="min-w-0 truncate text-[color:var(--ink)]/80">
                    {t("investMarkValue")}{" "}
                    <span className="text-[color:var(--ink)]">
                      {formatDurationSeconds(markValue, locale)}
                    </span>
                  </p>
                  <p className="min-w-0 truncate text-[color:var(--accent)]">
                    {t("investHourlyIncome")}{" "}
                    {formatDurationSeconds(hourlyIncome, locale, {
                      signed: true,
                    })}
                    /h
                  </p>
                  <p className="min-w-0 truncate text-[color:var(--ink)]/80">
                    {t("investNextDividend")}{" "}
                    <span className="text-[color:var(--ink)]">
                      {nextDividendWaitMs <= 0
                        ? t("investNextDividendReady")
                        : formatDurationSeconds(
                            Math.ceil(nextDividendWaitMs / 1_000),
                            locale
                          )}
                    </span>
                  </p>
                </div>
              </section>
            </div>

            {pactLeftSec > 0 ? (
              <div
                role="status"
                className="tl-card mb-2 bg-violet-500/15 px-2.5 py-2"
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
                className="tl-card mb-2 bg-cyan-400/10 px-2.5 py-2"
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
                className="tl-card mb-2 min-h-11 w-full bg-cyan-400/10 text-[12px] font-bold tracking-wide text-cyan-100"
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

            <div className="chrome-glass sticky top-0 z-30 -mx-3 px-3 py-2 sm:-mx-4 sm:px-4">
              <div
                role="tablist"
                aria-label={t("investMarket")}
                className="tl-seg grid-cols-3"
              >
                {tabs.map((tab) => {
                  const active = genre === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-active={active ? "1" : "0"}
                      onClick={() => {
                        haptic(8);
                        setGenre(tab.id);
                      }}
                      className="tl-seg-item min-h-11"
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Extreme density: ~3 rows visible in the phone frame list band. */}
            {markValue <= 0 ? (
              <p className="mt-2 text-[12px] font-semibold text-[color:var(--ink)]/80">
                {t("investFreshHint")}
              </p>
            ) : null}

            <ul className="tl-card mt-2 divide-y divide-[color:var(--line)]">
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
                      className="flex min-h-11 w-full items-center gap-2 py-2.5 pl-3 pr-3 text-left transition active:bg-[color:var(--market-inset)]"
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
                        <span className="font-mono text-[11px] text-[color:var(--ink)]/70">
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
                            className="text-center text-[10px] font-bold tracking-wider text-[color:var(--death-ink)]"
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
                className="tl-card mt-3 px-3 py-2.5 font-mono text-sm text-[color:var(--gain)]"
                role="status"
              >
                {flash}
              </p>
            ) : null}

            {process.env.NODE_ENV === "development" && state.tradeNote ? (
              <p className="mt-2 text-[11px] leading-relaxed text-[color:var(--ink)]/60">
                {state.tradeNote}
              </p>
            ) : null}
          </motion.div>
        ) : (
          <motion.div
            key="detail"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: PUSH_EASE }}
            className="absolute inset-0 flex min-h-0 flex-col overflow-hidden overflow-x-hidden"
          >
            <div className="flex shrink-0 items-center gap-1.5 pb-1.5">
              <button
                type="button"
                onClick={closeDetail}
                className="tl-icon-btn shrink-0 text-[color:var(--ink)] transition active:scale-95"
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
              {activeId ? <AssetMark assetId={activeId} size={24} /> : null}
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-lg leading-none tracking-[0.05em] text-[color:var(--ink)]">
                  {activeId ? t(assetMessageKey(activeId)) : ""}
                </p>
                <p className="mt-0.5 truncate text-[11px] leading-snug text-[color:var(--ink)]/75">
                  {detailFlavor ? t(detailFlavor.outlookKey) : ""}
                </p>
              </div>
              {detailRow ? (
                <div className="shrink-0 text-right">
                  <p className="font-mono text-base font-semibold tabular-nums leading-none text-[color:var(--ink)]">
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

            <div className="flex min-h-0 flex-1 flex-col gap-1.5">
              <div
                className={
                  detailChange >= 0
                    ? "min-h-0 flex-1 text-[color:var(--gain)]"
                    : "min-h-0 flex-1 text-[color:var(--danger)]"
                }
              >
                <Sparkline
                  values={detailSeries}
                  width={320}
                  height={160}
                  fill
                  className="h-full w-full"
                />
              </div>
              <div className="grid shrink-0 grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <p className="min-w-0 truncate">
                  {t("investHeld")}{" "}
                  <span className="text-[color:var(--ink)]">
                    {formatPrice(detailAmt)}
                  </span>
                </p>
                <p className={`min-w-0 truncate ${pnlTone(detailPnl?.amountT ?? 0)}`}>
                  {t("investPnl")}{" "}
                  {detailAmt > 0 && detailPnl
                    ? formatDurationSeconds(detailPnl.amountT, locale, {
                        signed: true,
                      })
                    : "—"}
                </p>
                <p className="min-w-0 truncate text-right text-[color:var(--ink)]/80">
                  {detailDiv > 0
                    ? `+${formatDurationSeconds(detailDiv, locale)}`
                    : t("investNoDiv")}
                </p>
              </div>
            </div>

            <section className="tl-card shrink-0 space-y-1.5 px-2.5 py-2">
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
                  className="flex h-10 w-10 shrink-0 items-center justify-center bg-[color:var(--surface-strong)] font-display text-xl leading-none text-[color:var(--ink)] shadow-[var(--elev-1)] transition active:scale-[0.96] active:text-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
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
                    const n = Math.floor(Number(raw));
                    setAmountStr(Number.isFinite(n) ? String(Math.max(0, n)) : "");
                    setPending(null);
                  }}
                  onBlur={() => {
                    const n = Math.floor(Number(amountStr));
                    setAmountStr(Number.isFinite(n) && n > 0 ? String(n) : "1");
                  }}
                  disabled={life.isDead || busy}
                  className="tl-input block h-10 min-w-0 flex-1 px-2 text-center font-mono text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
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
                  className="flex h-10 w-10 shrink-0 items-center justify-center bg-[color:var(--accent)]/15 font-display text-xl leading-none text-[color:var(--accent)] shadow-[var(--elev-1)] transition active:scale-[0.96] active:bg-[color:var(--accent)]/25 disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="+"
                >
                  +
                </button>
              </div>
              <p className="font-mono text-[10px] tabular-nums text-[color:var(--ink)]/70">
                {t("investCost")}{" "}
                <span className="text-[color:var(--ink)]">
                  {formatDurationSeconds(estCost, locale)}
                </span>
                {" · "}
                {t("investProceeds")}{" "}
                <span className="text-[color:var(--ink)]">
                  {formatDurationSeconds(estProceeds, locale)}
                </span>
                {detailAmt <= 0 ? ` · ${t("investSellEmpty")}` : ""}
                {detailRow &&
                maxBuyAmount(life.remainingTimeT, detailRow.priceInT) <= 0
                  ? ` · ${t("investBuyDimmed")}`
                  : ""}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={
                    life.isDead || busy || !detailRow || detailBuyMaxQty <= 0
                  }
                  onClick={() => {
                    if (!detailRow) return;
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    haptic(8);
                    setMaxBuyQty(detailRow.priceInT);
                  }}
                  className="btn-steel min-h-12 px-2 text-[13px] font-bold text-[color:var(--accent)]"
                >
                  {t("investMaxBuy")}
                </button>
                <button
                  type="button"
                  disabled={life.isDead || busy || detailAmt <= 0}
                  onClick={() => {
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    haptic(8);
                    setMaxSellQty(detailAmt);
                  }}
                  className="btn-steel min-h-12 px-2 text-[13px] font-bold"
                >
                  {t("investMaxSell")}
                </button>
                <button
                  type="button"
                  disabled={
                    life.isDead ||
                    busy ||
                    !detailRow ||
                    amount <= 0 ||
                    maxBuyAmount(life.remainingTimeT, detailRow.priceInT) <= 0
                  }
                  onClick={() => {
                    haptic(12);
                    requestTrade("buy");
                  }}
                  title={
                    detailRow &&
                    maxBuyAmount(life.remainingTimeT, detailRow.priceInT) <= 0
                      ? t("investBuyDimmed")
                      : undefined
                  }
                  className="btn-primary min-h-14 px-2 text-[15px]"
                >
                  {t("investQuickBuy")}
                </button>
                <button
                  type="button"
                  disabled={life.isDead || busy || detailAmt <= 0}
                  title={detailAmt <= 0 ? t("investSellEmpty") : undefined}
                  onClick={() => {
                    haptic(12);
                    requestTrade("sell");
                  }}
                  className="btn-steel min-h-14 px-2 text-[15px] font-semibold"
                >
                  {t("investQuickSell")}
                </button>
              </div>
              {flash || tradeError ? (
                <p
                  className={`text-[11px] font-semibold ${
                    tradeError
                      ? "text-[color:var(--danger)]"
                      : "text-[color:var(--gain)]"
                  }`}
                  role={tradeError ? "alert" : "status"}
                >
                  {tradeError ?? flash}
                </p>
              ) : null}
            </section>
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
              : pending.costOrProceeds - (pending.taxT ?? 0),
            locale
          )}
          taxLabel={
            pending.side === "sell" && (pending.taxT ?? 0) > 0
              ? t("investConfirmTax", {
                  amount: formatDurationSeconds(pending.taxT ?? 0, locale),
                  pct: String(pending.taxPct ?? 0),
                })
              : null
          }
          remainingAfterLabel={formatCountdownClock(
            Math.max(
              0,
              (life.remainingTimeT +
                (pending.side === "buy"
                  ? -pending.costOrProceeds
                  : pending.costOrProceeds - (pending.taxT ?? 0))) *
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
