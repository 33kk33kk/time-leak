"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { useBgm } from "@/components/BgmProvider";
import { RankingsList } from "@/components/RankingsList";
import { PrestigeShop } from "@/components/PrestigeShop";
import {
  formatCountdownClock,
  formatDurationMs,
  formatDurationSeconds,
  formatPnlRate,
} from "@/lib/formatDuration";
import type { Locale } from "@/lib/i18n/messages";
import { mockLifeHeaders } from "@/lib/mockLifeHeader";
import {
  MOCK_DEMO_USER_ID,
  mockRankings,
  mockSeedPrices,
  type MarketPriceRow,
  type RankingRow,
} from "@/lib/mockMarket";
import { safeFetch } from "@/lib/safeFetch";
import { GENRE_ACCENT, estimateDividendT } from "@/lib/assetFlavor";
import {
  assetsInGenre,
  ensureStartedAt,
  readRealizedPnlT,
  readSnatchStats,
  readStartedAt,
  readTradeConfirmEnabled,
  writeTradeConfirmEnabled,
  type InvestGenre,
  type SnatchStats,
} from "@/lib/playerStats";
import {
  getPrestigeItem,
  readPrestigeSnapshot,
  type PrestigeSnapshot,
} from "@/lib/prestige";
import { ASSET_IDS, type AssetId } from "@/lib/tradeAssets";

function genreValueT(
  genre: InvestGenre,
  holdings: Record<AssetId, number>,
  prices: MarketPriceRow[]
): number {
  let sum = 0;
  for (const id of assetsInGenre(genre)) {
    const amt = holdings[id] ?? 0;
    if (!(amt > 0)) continue;
    const price = prices.find((p) => p.assetId === id)?.priceInT ?? 0;
    sum += amt * price;
  }
  return sum;
}

function hourlyIncomeT(
  holdings: Record<AssetId, number>,
  prices: MarketPriceRow[]
): number {
  let sum = 0;
  for (const id of ASSET_IDS) {
    const amt = holdings[id] ?? 0;
    if (!(amt > 0)) continue;
    const price = prices.find((p) => p.assetId === id)?.priceInT ?? 0;
    sum += estimateDividendT(id, amt, price);
  }
  return sum;
}

export default function HomePage() {
  const { t, locale, setLocale } = useI18n();
  const life = useLife();
  const bgm = useBgm();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [snatch, setSnatch] = useState<SnatchStats>({
    wins: 0,
    losses: 0,
    draws: 0,
    winningsT: 0,
  });
  const [realizedPnl, setRealizedPnl] = useState(0);
  const [showRankings, setShowRankings] = useState(false);
  const [rankings, setRankings] = useState<RankingRow[]>([]);
  const [prices, setPrices] = useState<MarketPriceRow[]>([]);
  const [rankingsMode, setRankingsMode] = useState<"mock" | "live" | null>(
    null
  );
  const [rankingsError, setRankingsError] = useState<string | null>(null);
  const [rankingsLoading, setRankingsLoading] = useState(false);
  const [tradeConfirm, setTradeConfirm] = useState(true);
  const [prestige, setPrestige] = useState<PrestigeSnapshot>(() => ({
    owned: [],
    titleId: null,
    flairId: null,
    wastedT: 0,
    vipPref: false,
    hasVipPass: false,
  }));

  useEffect(() => {
    setTradeConfirm(readTradeConfirmEnabled());
    setPrestige(readPrestigeSnapshot());
  }, []);

  useEffect(() => {
    if (!life.ready) return;
    setStartedAt(ensureStartedAt(Date.now()));
    setSnatch(readSnatchStats());
    setRealizedPnl(readRealizedPnlT());
    setPrestige(readPrestigeSnapshot());
  }, [life.ready, life.flash, life.holdings]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Soft refresh achievements when returning to Home.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") {
        setSnatch(readSnatchStats());
        setRealizedPnl(readRealizedPnlT());
        setStartedAt(readStartedAt() ?? ensureStartedAt());
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const loadMarket = useCallback(async () => {
    if (!life.ready) return;
    setRankingsLoading(true);
    setRankingsError(null);
    const result = await safeFetch("/api/market", {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        ...(mockLifeHeaders(Math.floor(life.remainingTimeT)) as Record<
          string,
          string
        >),
      },
    });
    if (!result.ok) {
      // Keep Try Live usable when the server briefly restarts.
      setPrices(mockSeedPrices());
      setRankings(mockRankings());
      setRankingsMode("mock");
      setRankingsError(null);
      setRankingsLoading(false);
      return;
    }
    const data = result.json as {
      mode: "mock" | "live";
      prices: MarketPriceRow[];
      rankings: RankingRow[];
    };
    setPrices(data.prices);
    setRankings(data.rankings);
    setRankingsMode(data.mode);
    setRankingsLoading(false);
  }, [life.ready, life.remainingTimeT]);

  useEffect(() => {
    if (!life.ready) return;
    void loadMarket();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once when life hydrates; not every tick
  }, [life.ready]);

  const livedMs = useMemo(() => {
    if (startedAt == null) return 0;
    return Math.max(0, nowMs - startedAt);
  }, [startedAt, nowMs]);

  const stocksT = genreValueT("stocks", life.holdings, prices);
  const cryptoT = genreValueT("crypto", life.holdings, prices);
  const reT = genreValueT("real_estate", life.holdings, prices);
  const cashT = life.remainingTimeT;
  const totalT = cashT + stocksT + cryptoT + reT;
  const incomeT = hourlyIncomeT(life.holdings, prices);
  const assetRows: {
    key: "homeAssetCash" | "homeAssetStocks" | "homeAssetCrypto" | "homeAssetRealEstate";
    value: number;
    accent: string;
    wash: string;
  }[] = [
    {
      key: "homeAssetCash",
      value: cashT,
      accent: "var(--accent)",
      wash: "rgba(180, 20, 42, 0.08)",
    },
    {
      key: "homeAssetStocks",
      value: stocksT,
      accent: GENRE_ACCENT.stocks.accent,
      wash: GENRE_ACCENT.stocks.wash,
    },
    {
      key: "homeAssetCrypto",
      value: cryptoT,
      accent: GENRE_ACCENT.crypto.accent,
      wash: GENRE_ACCENT.crypto.wash,
    },
    {
      key: "homeAssetRealEstate",
      value: reT,
      accent: GENRE_ACCENT.real_estate.accent,
      wash: GENRE_ACCENT.real_estate.wash,
    },
  ];

  const decided = snatch.wins + snatch.losses;
  const winRate = decided > 0 ? snatch.wins / decided : 0;

  const highlightId =
    rankingsMode === "mock"
      ? MOCK_DEMO_USER_ID
      : rankings.find((r) => r.displayName === "You")?.userId;

  const langOptions: Locale[] = ["ja", "en"];

  return (
    <div className="relative overflow-hidden px-4 py-6">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-[radial-gradient(ellipse_at_70%_0%,rgba(196,30,58,0.22),transparent_62%)]"
      />
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -right-8 top-16 h-28 w-28 rounded-full border border-[color:var(--accent)]/25"
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
      />

      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative"
      >
        <p className="font-display text-7xl leading-[0.8] tracking-[0.08em] text-[color:var(--ink)]">
          {t("brand")}
        </p>
        <motion.div
          initial={{ opacity: 0, x: -8 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.12, duration: 0.4 }}
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          {prestige.titleId ? (
            <span
              className="font-prestige px-2.5 py-1 text-[12px] font-semibold tracking-wide text-[color:var(--death-ink)]"
              style={{
                background:
                  getPrestigeItem(prestige.titleId)?.accent ?? "#c41e3a",
              }}
            >
              {t(getPrestigeItem(prestige.titleId)!.nameKey)}
            </span>
          ) : (
            <span className="font-prestige text-[12px] text-[color:var(--muted)]">
              {t("prestigeNoTitle")}
            </span>
          )}
          <span className="font-mono text-[11px] font-medium tabular-nums text-[color:var(--accent)]">
            {t("prestigeWastedLabel")}{" "}
            {formatDurationSeconds(prestige.wastedT, locale)}
          </span>
        </motion.div>
        <p className="eyebrow mt-5">{t("homeStatusTitle")}</p>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1, duration: 0.45 }}
        className="relative mt-5 grid grid-cols-2 gap-2.5"
      >
        <div className="panel px-3 py-3">
          <p className="eyebrow">{t("homeLivedLabel")}</p>
          <p className="mt-2 font-mono text-lg tabular-nums text-[color:var(--ink)]">
            {life.ready
              ? formatDurationMs(livedMs, locale)
              : t("lifeSyncing")}
          </p>
        </div>
        <div className="panel relative overflow-hidden px-3 py-3">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(196,30,58,0.1),transparent_60%)]"
          />
          <p className="eyebrow relative">{t("homeRemainingLabel")}</p>
          <p
            className={`relative mt-2 font-mono text-lg tabular-nums ${
              life.isDead
                ? "text-[color:var(--danger)]"
                : "text-[color:var(--accent)]"
            }`}
          >
            {!life.ready
              ? t("lifeSyncing")
              : life.isDead
                ? t("lifeTimeUp")
                : formatCountdownClock(life.displayMs)}
          </p>
        </div>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.16, duration: 0.45 }}
        className="panel relative mt-8"
      >
        <div className="panel-head flex items-center justify-between gap-2">
          <p className="eyebrow">{t("homePortfolioBoard")}</p>
          <p className="font-mono text-[11px] tabular-nums text-[color:var(--gain)]">
            {t("investHourlyIncome")} +
            {formatDurationSeconds(incomeT, locale)}
          </p>
        </div>
        <ul className="divide-y divide-[color:var(--line)]">
          {assetRows.map((row) => {
            const share = totalT > 0 ? row.value / totalT : 0;
            return (
              <li
                key={row.key}
                className="px-3 py-2.5"
                style={{ background: row.wash }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0"
                      style={{ background: row.accent }}
                      aria-hidden
                    />
                    <span className="text-sm font-medium text-[color:var(--ink)]">
                      {t(row.key)}
                    </span>
                  </div>
                  <span className="font-mono text-sm font-semibold tabular-nums text-[color:var(--ink)]">
                    {formatDurationSeconds(row.value, locale)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden bg-[color:var(--line)]">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.min(100, share * 100)}%`,
                        background: row.accent,
                      }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right font-mono text-[10px] tabular-nums text-[color:var(--muted)]">
                    {formatPnlRate(share).replace("+", "")}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex items-baseline justify-between gap-2 border-t border-[color:var(--line)] px-3 py-2.5">
          <span className="text-sm font-semibold text-[color:var(--ink)]">
            {t("homeAssetTotal")}
          </span>
          <span className="font-mono text-base font-semibold tabular-nums text-[color:var(--accent)]">
            {formatDurationSeconds(totalT, locale)}
          </span>
        </div>
        <p className="border-t border-[color:var(--line)] px-3 py-1.5 text-[10px] text-[color:var(--muted)]">
          {t("homeIncomeHint")} · {t("homeShareOfTotal")}
        </p>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.4 }}
        className="relative mt-8"
      >
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("homeAchievementsTitle")}
        </p>
        <div className="mt-3 space-y-3">
          <div className="border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-3">
            <p className="text-xs font-semibold tracking-wide text-[color:var(--ink)]">
              {t("navSnatch")}
            </p>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div>
                <dt className="text-[10px] text-[color:var(--muted)]">
                  {t("homeSnatchWinnings")}
                </dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[color:var(--ink)]">
                  {formatDurationSeconds(snatch.winningsT, locale, {
                    signed: true,
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] text-[color:var(--muted)]">
                  {t("homeSnatchWins")}
                </dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[color:var(--ink)]">
                  {snatch.wins}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] text-[color:var(--muted)]">
                  {t("homeSnatchWinRate")}
                </dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[color:var(--ink)]">
                  {formatPnlRate(winRate)}
                </dd>
              </div>
            </dl>
          </div>
          <div className="flex items-baseline justify-between gap-3 border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-3">
            <p className="text-xs font-semibold tracking-wide text-[color:var(--ink)]">
              {t("homeInvestRealized")}
            </p>
            <p
              className={`font-mono text-sm tabular-nums ${
                realizedPnl > 0
                  ? "text-[color:var(--gain)]"
                  : realizedPnl < 0
                    ? "text-[color:var(--danger)]"
                    : "text-[color:var(--ink)]"
              }`}
            >
              {formatDurationSeconds(realizedPnl, locale, { signed: true })}
            </p>
          </div>
        </div>
      </motion.section>

      <PrestigeShop onChange={setPrestige} />

      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.26, duration: 0.4 }}
        className="relative mt-8"
      >
        <button
          type="button"
          onClick={() => {
            const next = !showRankings;
            setShowRankings(next);
            if (next) void loadMarket();
          }}
          className="btn-steel w-full"
        >
          {showRankings ? t("homeHideRankings") : t("homeViewRankings")}
        </button>

        <AnimatePresence>
          {showRankings ? (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-4">
                {rankingsLoading ? (
                  <p className="font-mono text-sm text-[color:var(--muted)]">
                    {t("investLoading")}
                  </p>
                ) : rankingsError ? (
                  <p className="text-sm text-[color:var(--danger)]" role="alert">
                    {rankingsError}
                  </p>
                ) : (
                  <RankingsList
                    rankings={rankings}
                    highlightUserId={highlightId}
                    highlightTitle={
                      prestige.titleId
                        ? t(getPrestigeItem(prestige.titleId)!.nameKey)
                        : null
                    }
                    highlightWastedT={prestige.wastedT}
                  />
                )}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.32, duration: 0.4 }}
        className="relative mt-10 border-t border-[color:var(--line)] pt-6"
        id="settings"
      >
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("homeSettingsTitle")}
        </p>
        <p className="mt-2 text-xs text-[color:var(--muted)]">
          {t("homeSettingsHint")}
        </p>
        <div className="mt-4">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
            {t("homeSettingsLang")}
          </p>
          <div
            className="mt-2 flex overflow-hidden border border-[color:var(--line)] text-sm font-semibold"
            role="group"
            aria-label={t("homeSettingsLang")}
          >
            {langOptions.map((opt) => {
              const active = locale === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setLocale(opt)}
                  className={`min-h-11 flex-1 px-3 py-2 transition ${
                    active
                      ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                      : "bg-transparent text-[color:var(--muted)]"
                  }`}
                >
                  {opt === "ja" ? t("langJa") : t("langEn")}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
            {t("homeSettingsTradeConfirm")}
          </p>
          <p className="mt-1 text-xs text-[color:var(--muted)]">
            {t("homeSettingsTradeConfirmHint")}
          </p>
          <div
            className="mt-2 flex overflow-hidden border border-[color:var(--line)] text-sm font-semibold"
            role="group"
            aria-label={t("homeSettingsTradeConfirm")}
          >
            {(
              [
                [true, "homeSettingsTradeConfirmOn"],
                [false, "homeSettingsTradeConfirmOff"],
              ] as const
            ).map(([on, key]) => {
              const active = tradeConfirm === on;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTradeConfirm(on);
                    writeTradeConfirmEnabled(on);
                  }}
                  className={`min-h-11 flex-1 px-3 py-2 transition ${
                    active
                      ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                      : "bg-transparent text-[color:var(--muted)]"
                  }`}
                >
                  {t(key)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
            {t("homeSettingsBgm")}
          </p>
          <p className="mt-1 text-xs text-[color:var(--muted)]">
            {t("homeSettingsBgmHint")}
          </p>
          <div
            className="mt-2 flex overflow-hidden border border-[color:var(--line)] text-sm font-semibold"
            role="group"
            aria-label={t("homeSettingsBgm")}
          >
            {(
              [
                [false, "homeSettingsBgmOn"],
                [true, "homeSettingsBgmOff"],
              ] as const
            ).map(([mute, key]) => {
              const active = bgm.muted === mute;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    bgm.unlock();
                    bgm.setMuted(mute);
                  }}
                  className={`min-h-11 flex-1 px-3 py-2 transition ${
                    active
                      ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                      : "bg-transparent text-[color:var(--muted)]"
                  }`}
                >
                  {t(key)}
                </button>
              );
            })}
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-[color:var(--muted)]">
          {t("homeSyncHint")}
        </p>
      </motion.section>
    </div>
  );
}
