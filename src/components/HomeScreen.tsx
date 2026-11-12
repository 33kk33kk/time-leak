"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife, useLifeDisplayMs } from "@/components/LifeProvider";
import { useBgm } from "@/components/BgmProvider";
import { RankingBoard, type RankingBoardKind } from "@/components/RankingBoard";
import { HomeRetentionBlocks } from "@/components/HomeRetentionBlocks";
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
  mockSnatchOutsideTop100,
  mockSnatchRankings,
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
import { readSnatchRating } from "@/lib/snatchRating";
import {
  getPrestigeItem,
  readPrestigeSnapshot,
  type PrestigeSnapshot,
} from "@/lib/prestige";
import {
  getInventoryCount,
  grantInventoryItem,
  setInventoryCount,
} from "@/lib/inventory";
import {
  canChangeDisplayName,
  defaultPlayerProfile,
  readProfile,
  setDisplayName,
  type PlayerProfile,
} from "@/lib/playerProfile";
import { playGameSfx } from "@/lib/gameAudio";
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

export type HomeScreenProps = {
  /** False while Home pane is keep-alive-hidden — pause clocks / soft refresh. */
  active?: boolean;
};

export function HomeScreen({ active = true }: HomeScreenProps) {
  const { t, locale, setLocale } = useI18n();
  const life = useLife();
  const homeLifeMs = useLifeDisplayMs(life.ready && !life.isDead && active);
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
  const [rankings, setRankings] = useState<RankingRow[]>([]);
  const [snatchRankings, setSnatchRankings] = useState<RankingRow[]>([]);
  const [snatchOutside, setSnatchOutside] = useState<RankingRow | null>(null);
  const [rankingKind, setRankingKind] = useState<RankingBoardKind>("assets");
  const [prices, setPrices] = useState<MarketPriceRow[]>([]);
  const [rankingsMode, setRankingsMode] = useState<"mock" | "live" | null>(
    null
  );
  const [rankingsError, setRankingsError] = useState<string | null>(null);
  const [rankingsLoading, setRankingsLoading] = useState(false);
  const [tradeConfirm, setTradeConfirm] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [insuranceCount, setInsuranceCount] = useState(0);
  // SSR-safe default — hydrate from localStorage after mount (avoids 自分 vs saved name mismatch).
  const [profile, setProfile] = useState<PlayerProfile>(() =>
    defaultPlayerProfile()
  );
  const [profileReady, setProfileReady] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameFlash, setNameFlash] = useState<string | null>(null);
  const [prestige, setPrestige] = useState<PrestigeSnapshot>(() => ({
    owned: [],
    titleId: null,
    flairId: null,
    wastedT: 0,
    vipPref: false,
    hasVipPass: false,
  }));

  useEffect(() => {
    const hydrateProfile = () => {
      const p = readProfile();
      setProfile(p);
      setNameDraft(p.displayName);
      setProfileReady(true);
    };
    setTradeConfirm(readTradeConfirmEnabled());
    setPrestige(readPrestigeSnapshot());
    setInsuranceCount(getInventoryCount("loss_insurance_30"));
    hydrateProfile();
    window.addEventListener("time-leak:profile", hydrateProfile);
    window.addEventListener("storage", hydrateProfile);
    return () => {
      window.removeEventListener("time-leak:profile", hydrateProfile);
      window.removeEventListener("storage", hydrateProfile);
    };
  }, []);

  // Bottom tab → Home default: close settings / scroll top.
  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "home") return;
      setSettingsOpen(false);
      setNameFlash(null);
      const pane = document.querySelector('[data-main-tab="home"]');
      if (pane instanceof HTMLElement) pane.scrollTop = 0;
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, []);

  useEffect(() => {
    if (!life.ready) return;
    setStartedAt(ensureStartedAt(Date.now()));
    setSnatch(readSnatchStats());
    setRealizedPnl(readRealizedPnlT());
    setPrestige(readPrestigeSnapshot());
  }, [life.ready, life.flash, life.holdings]);

  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  // Soft refresh achievements when returning to Home pane / document.
  useEffect(() => {
    if (!active) return;
    setSnatch(readSnatchStats());
    setRealizedPnl(readRealizedPnlT());
    setStartedAt(readStartedAt() ?? ensureStartedAt());
    setPrestige(readPrestigeSnapshot());
    const onVis = () => {
      if (document.visibilityState === "visible") {
        setSnatch(readSnatchStats());
        setRealizedPnl(readRealizedPnlT());
        setStartedAt(readStartedAt() ?? ensureStartedAt());
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [active]);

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
      setRankings(mockRankings(Math.floor(life.remainingTimeT)));
      {
        const stats = readSnatchStats();
        const you = {
          rating: readSnatchRating().rating,
          bestStreak: stats.bestWinStreak,
          winningsT: stats.winningsT,
        };
        setSnatchRankings(mockSnatchRankings(you));
        setSnatchOutside(mockSnatchOutsideTop100(you));
      }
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
    // Prefer a full mock top-100 board so the Home ranking frame feels real.
    setRankings(
      data.mode === "mock" || data.rankings.length < 20
        ? mockRankings(Math.floor(life.remainingTimeT))
        : data.rankings.slice(0, 100)
    );
    {
      const stats = readSnatchStats();
      const you = {
        rating: readSnatchRating().rating,
        bestStreak: stats.bestWinStreak,
        winningsT: stats.winningsT,
      };
      setSnatchRankings(mockSnatchRankings(you));
      setSnatchOutside(mockSnatchOutsideTop100(you));
    }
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
      wash: "rgba(196, 30, 58, 0.16)",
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
    rankingsMode === "mock" || rankingsMode == null
      ? MOCK_DEMO_USER_ID
      : rankings.find((r) => r.displayName === "You")?.userId ??
        MOCK_DEMO_USER_ID;

  const activeRankings =
    rankingKind === "assets" ? rankings : snatchRankings;
  const activeOutside = rankingKind === "snatch" ? snatchOutside : null;

  const langOptions: Locale[] = ["ja", "en"];

  return (
    <div className="relative overflow-x-hidden px-4 pb-6 pt-4">
      <button
        type="button"
        aria-label={t("homeSettingsOpen")}
        aria-expanded={settingsOpen}
        onClick={() => setSettingsOpen(true)}
        className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center border border-[color:var(--line)] bg-[color:var(--surface-strong)] text-[color:var(--ink)] transition active:scale-95"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.6 6.4l1.6 1.6M17.8 16l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 17.6l1.6-1.6M17.8 8l1.6-1.6" />
        </svg>
      </button>

      <section className="relative pr-12">
        <div className="flex flex-wrap items-end gap-2">
          <p
            data-brand-landing="home"
            className="font-display text-5xl leading-none tracking-[0.08em] text-[color:var(--ink)]"
          >
            {t("brand")}
          </p>
          {prestige.titleId ? (
            <span
              className="mb-1 font-prestige px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[color:var(--death-ink)]"
              style={{
                background:
                  getPrestigeItem(prestige.titleId)?.accent ?? "#c41e3a",
              }}
            >
              {t(getPrestigeItem(prestige.titleId)!.nameKey)}
            </span>
          ) : null}
        </div>
        <p
          className="mt-2 truncate text-[14px] font-semibold text-[color:var(--ink)]"
          suppressHydrationWarning
        >
          {profileReady ? profile.displayName : "\u00a0"}
        </p>
        <p className="eyebrow mt-2">{t("homeStatusTitle")}</p>
      </section>

      <section className="relative mt-2 grid grid-cols-2 gap-2">
        <div className="panel px-2.5 py-2">
          <p className="eyebrow">{t("homeLivedLabel")}</p>
          <p className="mt-1 font-mono text-base tabular-nums text-[color:var(--ink)]">
            {life.ready
              ? formatDurationMs(livedMs, locale)
              : t("lifeSyncing")}
          </p>
        </div>
        <div className="panel relative overflow-hidden px-2.5 py-2">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(196,30,58,0.1),transparent_60%)]"
          />
          <p className="eyebrow relative">{t("homeRemainingLabel")}</p>
          <p
            className={`relative mt-1 font-mono text-base tabular-nums ${
              life.isDead
                ? "text-[color:var(--danger)]"
                : "text-[color:var(--accent)]"
            }`}
          >
            {!life.ready
              ? t("lifeSyncing")
              : life.isDead
                ? t("lifeTimeUp")
                : formatCountdownClock(homeLifeMs)}
          </p>
        </div>
      </section>

      <HomeRetentionBlocks
        active={active}
        hourlyIncomeT={incomeT}
        assetsRank={
          rankings.find((r) => r.userId === highlightId)?.rank ?? null
        }
        snatchRank={
          snatchRankings.find((r) => r.userId === highlightId)?.rank ??
          snatchOutside?.rank ??
          null
        }
      />

      <section className="relative mt-3">
        {rankingsLoading ? (
          <p className="font-mono text-sm text-[color:var(--ink)]">
            {t("investLoading")}
          </p>
        ) : rankingsError ? (
          <p className="text-sm text-[color:var(--danger)]" role="alert">
            {rankingsError}
          </p>
        ) : (
          <RankingBoard
            kind={rankingKind}
            onKindChange={setRankingKind}
            rankings={activeRankings}
            outsideYou={activeOutside}
            highlightUserId={highlightId}
            highlightDisplayName={
              profileReady ? profile.displayName : null
            }
            highlightTitle={
              prestige.titleId
                ? t(getPrestigeItem(prestige.titleId)!.nameKey)
                : null
            }
            viewportRows={10}
          />
        )}
      </section>

      <section className="panel relative mt-4">
        <div className="flex items-center justify-between gap-2 border-b border-[color:var(--line)] px-2.5 py-1.5">
          <p className="eyebrow">{t("homePortfolioBoard")}</p>
          <p className="font-mono text-[10px] tabular-nums text-[color:var(--gain)]">
            +{formatDurationSeconds(incomeT, locale)}
            <span className="ml-1 text-[color:var(--ink)]/70">/h</span>
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-px bg-[color:var(--line)]">
          {assetRows.map((row) => (
            <li
              key={row.key}
              className="flex items-baseline justify-between gap-1 bg-[color:var(--surface)] px-2 py-1.5"
              style={{ background: row.wash }}
            >
              <span className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-[color:var(--ink)]">
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0"
                  style={{ background: row.accent }}
                  aria-hidden
                />
                <span className="truncate">{t(row.key)}</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[color:var(--ink)]">
                {formatDurationSeconds(row.value, locale)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-baseline justify-between gap-2 border-t border-[color:var(--line)] px-2.5 py-1.5">
          <span className="text-[12px] font-semibold text-[color:var(--ink)]">
            {t("homeAssetTotal")}
          </span>
          <span className="font-mono text-sm font-semibold tabular-nums text-[color:var(--accent)]">
            {formatDurationSeconds(totalT, locale)}
          </span>
        </div>
      </section>

      <section className="relative mt-4">
        <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--ink)]/80">
          {t("homeAchievementsTitle")}
        </p>
        <div className="mt-1.5 grid grid-cols-4 gap-1.5">
          <div className="border border-[color:var(--line)] bg-[color:var(--surface)] px-1.5 py-1.5 text-center">
            <p className="text-[9px] text-[color:var(--ink)]/75">
              {t("homeSnatchWinnings")}
            </p>
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[color:var(--ink)]">
              {formatDurationSeconds(snatch.winningsT, locale, { signed: true })}
            </p>
          </div>
          <div className="border border-[color:var(--line)] bg-[color:var(--surface)] px-1.5 py-1.5 text-center">
            <p className="text-[9px] text-[color:var(--ink)]/75">
              {t("homeSnatchWins")}
            </p>
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[color:var(--ink)]">
              {snatch.wins}
            </p>
          </div>
          <div className="border border-[color:var(--line)] bg-[color:var(--surface)] px-1.5 py-1.5 text-center">
            <p className="text-[9px] text-[color:var(--ink)]/75">
              {t("homeSnatchWinRate")}
            </p>
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[color:var(--ink)]">
              {formatPnlRate(winRate)}
            </p>
          </div>
          <div className="border border-[color:var(--line)] bg-[color:var(--surface)] px-1.5 py-1.5 text-center">
            <p className="text-[9px] text-[color:var(--ink)]/75">
              {t("homeInvestRealized")}
            </p>
            <p
              className={`mt-0.5 font-mono text-[11px] tabular-nums ${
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
      </section>

      {settingsOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={t("homeSettingsTitle")}
        >
          <button
            type="button"
            aria-label={t("homeSettingsClose")}
            className="absolute inset-0 bg-black/55"
            onClick={() => setSettingsOpen(false)}
          />
          <div className="relative z-[1] flex max-h-[min(72dvh,620px)] w-full max-w-[390px] flex-col border-t border-[color:var(--line)] bg-[color:var(--surface-strong)] shadow-[0_-12px_40px_rgba(0,0,0,0.35)]">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--line)] px-3 py-2.5">
              <p className="font-display text-xl tracking-[0.06em] text-[color:var(--ink)]">
                {t("homeSettingsTitle")}
              </p>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="min-h-9 border border-[color:var(--line)] px-2.5 text-[12px] font-semibold text-[color:var(--ink)]"
              >
                {t("homeSettingsClose")}
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {/* 1. Name */}
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--accent)]">
                  {t("homeSettingsName")}
                </p>
                <div className="mt-1 flex gap-1.5">
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    maxLength={16}
                    className="min-h-9 min-w-0 flex-1 border border-[color:var(--line)] bg-[color:var(--surface)] px-2 text-[13px] text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const res = setDisplayName(nameDraft);
                      if (!res.ok) {
                        setNameFlash(
                          res.reason === "cooldown"
                            ? t("homeSettingsNameErrorCooldown")
                            : res.reason === "banned"
                              ? t("homeSettingsNameErrorBanned")
                              : t("homeSettingsNameErrorLen")
                        );
                        return;
                      }
                      setProfile(res.profile);
                      setNameDraft(res.profile.displayName);
                      setNameFlash(t("homeSettingsNameSaved"));
                      window.dispatchEvent(new Event("time-leak:profile"));
                    }}
                    className="shrink-0 bg-[color:var(--accent)] px-2.5 text-[11px] font-bold text-[color:var(--death-ink)]"
                  >
                    {t("homeSettingsNameSave")}
                  </button>
                </div>
                {(() => {
                  const gate = canChangeDisplayName();
                  if (gate.ok && !nameFlash) return null;
                  return (
                    <p className="mt-1 text-[10px] font-semibold text-[color:var(--gain)]">
                      {nameFlash
                        ? nameFlash
                        : !gate.ok
                          ? t("homeSettingsNameCooldown", {
                              when: formatDurationSeconds(
                                Math.max(
                                  0,
                                  Math.floor((gate.nextAtMs - Date.now()) / 1000)
                                ),
                                locale
                              ),
                            })
                          : null}
                    </p>
                  );
                })()}
              </div>

              {/* 2. Language */}
              <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--ink)]">
                  {t("homeSettingsLang")}
                </p>
                <div
                  className="flex overflow-hidden border border-[color:var(--line)] text-[12px] font-semibold"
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
                        className={`min-h-9 flex-1 px-2 transition ${
                          active
                            ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                            : "bg-transparent text-[color:var(--ink)]/75"
                        }`}
                      >
                        {opt === "ja" ? t("langJa") : t("langEn")}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Sound */}
              {(bgm.muted || bgm.sfxMuted) && (
                <button
                  type="button"
                  onClick={() => bgm.enableSound()}
                  className="min-h-9 w-full bg-[color:var(--accent)] text-[12px] font-bold text-[color:var(--death-ink)]"
                >
                  {t("audioEnableCta")}
                </button>
              )}
              {bgm.envWarning === "no-output" ? (
                <p role="status" className="text-[10px] text-[color:var(--ink)]/80">
                  {t("audioEnvNoOutputOnce")}
                  <button
                    type="button"
                    className="ml-2 underline"
                    onClick={() => bgm.clearEnvWarning()}
                  >
                    OK
                  </button>
                </p>
              ) : null}

              <div className="space-y-1.5 border border-[color:var(--line)] bg-[color:var(--surface)] px-2 py-2">
                <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                  <p className="text-[10px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsBgm")}
                  </p>
                  <div
                    className="flex overflow-hidden border border-[color:var(--line)] text-[11px] font-semibold"
                    role="group"
                  >
                    {(
                      [
                        [false, "homeSettingsBgmOn"],
                        [true, "homeSettingsBgmOff"],
                      ] as const
                    ).map(([mute, key]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          bgm.unlock();
                          bgm.setMuted(mute);
                        }}
                        className={`min-h-8 flex-1 px-1.5 ${
                          bgm.muted === mute
                            ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                            : "text-[color:var(--ink)]/75"
                        }`}
                      >
                        {t(key)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                  <p className="text-[10px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsBgmVolume")}
                  </p>
                  <div className="flex overflow-hidden border border-[color:var(--line)] text-[11px] font-semibold">
                    {(
                      [
                        [0, "homeSettingsVolLow"],
                        [1, "homeSettingsVolMid"],
                        [2, "homeSettingsVolHigh"],
                      ] as const
                    ).map(([level, key]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          bgm.unlock();
                          bgm.setBgmVolume(level);
                        }}
                        className={`min-h-8 flex-1 px-1 ${
                          bgm.bgmVolume === level
                            ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                            : "text-[color:var(--ink)]/75"
                        }`}
                      >
                        {t(key)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                  <p className="text-[10px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsSfx")}
                  </p>
                  <div className="flex overflow-hidden border border-[color:var(--line)] text-[11px] font-semibold">
                    {(
                      [
                        [false, "homeSettingsSfxOn"],
                        [true, "homeSettingsSfxOff"],
                      ] as const
                    ).map(([mute, key]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          bgm.unlock();
                          bgm.setSfxMuted(mute);
                        }}
                        className={`min-h-8 flex-1 px-1.5 ${
                          bgm.sfxMuted === mute
                            ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                            : "text-[color:var(--ink)]/75"
                        }`}
                      >
                        {t(key)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                  <p className="text-[10px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsSfxVolume")}
                  </p>
                  <div className="flex overflow-hidden border border-[color:var(--line)] text-[11px] font-semibold">
                    {(
                      [
                        [0, "homeSettingsVolLow"],
                        [1, "homeSettingsVolMid"],
                        [2, "homeSettingsVolHigh"],
                      ] as const
                    ).map(([level, key]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          bgm.unlock();
                          bgm.setSfxVolume(level);
                          playGameSfx("uiSoft");
                        }}
                        className={`min-h-8 flex-1 px-1 ${
                          bgm.sfxVolume === level
                            ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                            : "text-[color:var(--ink)]/75"
                        }`}
                      >
                        {t(key)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4. Trade confirm (secondary) */}
              <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ink)]">
                  {t("homeSettingsTradeConfirm")}
                </p>
                <div
                  className="flex overflow-hidden border border-[color:var(--line)] text-[12px] font-semibold"
                  role="group"
                >
                  {(
                    [
                      [true, "homeSettingsTradeConfirmOn"],
                      [false, "homeSettingsTradeConfirmOff"],
                    ] as const
                  ).map(([on, key]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setTradeConfirm(on);
                        writeTradeConfirmEnabled(on);
                      }}
                      className={`min-h-9 flex-1 px-2 ${
                        tradeConfirm === on
                          ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                          : "text-[color:var(--ink)]/75"
                      }`}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
              </div>

              {/* 5. Demo inventory (secondary) */}
              <div className="border border-[color:var(--line)]/70 px-2 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsInventory")}
                  </p>
                  <p className="font-mono text-[10px] tabular-nums text-[color:var(--accent)]">
                    {t("snatchInsuranceCount", { count: insuranceCount })}
                  </p>
                </div>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setInsuranceCount(
                        setInventoryCount("loss_insurance_30", 0)
                      );
                    }}
                    className="min-h-8 flex-1 border border-[color:var(--line)] text-[11px] font-semibold text-[color:var(--ink)]"
                  >
                    {t("homeSettingsInsuranceZero")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInsuranceCount(
                        grantInventoryItem("loss_insurance_30", 1)
                      );
                    }}
                    className="min-h-8 flex-1 bg-[color:var(--accent)] text-[11px] font-semibold text-[color:var(--death-ink)]"
                  >
                    {t("homeSettingsInsuranceGive")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
