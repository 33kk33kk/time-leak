"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useI18n } from "@/components/I18nProvider";
import { LifeClockText, useLife } from "@/components/LifeProvider";
import { useWorld } from "@/components/WorldProvider";
import { useBgm } from "@/components/BgmProvider";
import { RankingBoard, type RankingBoardKind } from "@/components/RankingBoard";
import { HomeRetentionBlocks } from "@/components/HomeRetentionBlocks";
import { LifeMark } from "@/components/LifeMark";
import { formatDurationSeconds } from "@/lib/formatDuration";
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
import { estimateDividendT } from "@/lib/assetFlavor";
import {
  ensureStartedAt,
  readSnatchStats,
  readStartedAt,
  readTradeConfirmEnabled,
  writeTradeConfirmEnabled,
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
import { playGameSfx, unlockGameAudio, type AudioLevel } from "@/lib/gameAudio";
import { haptic } from "@/lib/haptics";
import { IosToggle } from "@/components/IosToggle";
import { ASSET_IDS, type AssetId } from "@/lib/tradeAssets";
import { emitTabReset } from "@/lib/tabReset";
import {
  readPlayFlex,
  snatchHabitCtaKey,
  snatchHabitHintKey,
  snatchMatchesPlayed,
  visiblePlayFlex,
  type PlayFlexState,
} from "@/lib/playLoop";
import { HitGameHome } from "@/components/HitGameHome";
import {
  readRemindEnabled,
  shouldShowDailyNudge,
  writeRemindEnabled,
} from "@/lib/hitGame";
import {
  ensureTerritoryState,
  getTerritoryPlayerId,
  playerFactionId,
} from "@/lib/territory";
import { wipeLocalTimeLeakData } from "@/lib/wipeLocalData";
import { SettingsReleaseBlock } from "@/components/SettingsReleaseBlock";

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
  const world = useWorld();
  const bgm = useBgm();
  const [snatch, setSnatch] = useState<SnatchStats>({
    wins: 0,
    losses: 0,
    draws: 0,
    winningsT: 0,
    winStreak: 0,
    bestWinStreak: 0,
    lastOutcome: null,
    lastPlayedAtMs: null,
    lastOppName: null,
  });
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
  const [remindOn, setRemindOn] = useState(true);
  const [insuranceCount, setInsuranceCount] = useState(0);
  // SSR-safe default — hydrate from localStorage after mount (avoids 自分 vs saved name mismatch).
  const [profile, setProfile] = useState<PlayerProfile>(() =>
    defaultPlayerProfile()
  );
  const [profileReady, setProfileReady] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameFlash, setNameFlash] = useState<string | null>(null);
  const [wipeArmed, setWipeArmed] = useState(false);
  const [settingsPortal, setSettingsPortal] = useState<Element | null>(null);
  const [prestige, setPrestige] = useState<PrestigeSnapshot>(() => ({
    owned: [],
    titleId: null,
    flairId: null,
    wastedT: 0,
    vipPref: false,
    hasVipPass: false,
  }));
  const [playFlex, setPlayFlex] = useState<PlayFlexState>({
    challenger: false,
    firstWin: false,
    foothold: false,
  });
  const [factionTint, setFactionTint] = useState<{
    name: string;
    color: string;
  } | null>(null);

  useEffect(() => {
    const hydrateProfile = () => {
      const p = readProfile();
      setProfile(p);
      setNameDraft(p.displayName);
      setProfileReady(true);
    };
    setTradeConfirm(readTradeConfirmEnabled());
    setRemindOn(readRemindEnabled());
    setPrestige(readPrestigeSnapshot());
    setInsuranceCount(getInventoryCount("loss_insurance_30"));
    hydrateProfile();
    setSettingsPortal(document.querySelector(".phone-frame"));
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
    ensureStartedAt(Date.now());
    setSnatch(readSnatchStats());
    setPrestige(readPrestigeSnapshot());
  }, [life.ready, life.flash, life.holdings]);

  // Soft refresh when returning to Home pane / document.
  useEffect(() => {
    if (!active) {
      setSettingsOpen(false);
      return;
    }
    setSnatch(readSnatchStats());
    ensureStartedAt(readStartedAt() ?? Date.now());
    setPrestige(readPrestigeSnapshot());
    setPlayFlex(readPlayFlex());
    const terr = ensureTerritoryState();
    const fid = playerFactionId(terr, getTerritoryPlayerId());
    const fac = fid ? terr.factions[fid] : null;
    setFactionTint(fac ? { name: fac.name, color: fac.color } : null);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        setSnatch(readSnatchStats());
        ensureStartedAt(readStartedAt() ?? Date.now());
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
      snatchRankings?: RankingRow[];
      playerId?: string;
    };
    setPrices(data.prices);
    setRankings(
      data.mode === "live" && data.rankings.length > 0
        ? data.rankings.slice(0, 100)
        : mockRankings(Math.floor(life.remainingTimeT))
    );
    {
      const stats = readSnatchStats();
      const you = {
        rating: readSnatchRating().rating,
        bestStreak: stats.bestWinStreak,
        winningsT: stats.winningsT,
      };
      setSnatchRankings(
        data.mode === "live" && data.snatchRankings && data.snatchRankings.length > 0
          ? data.snatchRankings.slice(0, 100)
          : mockSnatchRankings(you)
      );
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

  useEffect(() => {
    if (!life.ready || !active) return;
    const id = window.setInterval(() => {
      void loadMarket();
    }, 8_000);
    return () => window.clearInterval(id);
  }, [life.ready, active, loadMarket]);

  const incomeT = hourlyIncomeT(life.holdings, prices);

  const highlightId =
    world.playerId ||
    (rankingsMode === "mock" || rankingsMode == null
      ? MOCK_DEMO_USER_ID
      : rankings.find((r) => r.userId === world.playerId)?.userId ??
        MOCK_DEMO_USER_ID);

  const activeRankings =
    rankingKind === "assets" ? rankings : snatchRankings;
  const activeOutside = rankingKind === "snatch" ? snatchOutside : null;

  const earnedFlex = visiblePlayFlex(playFlex);
  const habitCtaKey = snatchHabitCtaKey(snatch);
  const habitHintKey = snatchHabitHintKey(snatch);
  const habitCta =
    habitCtaKey === "loopDailyStreak"
      ? t(habitCtaKey, { n: snatch.winStreak })
      : t(habitCtaKey);
  const habitHint =
    habitHintKey === "loopDailyStreakHint"
      ? t(habitHintKey, { n: snatch.winStreak })
      : t(habitHintKey);
  const dailyNudge =
    snatchMatchesPlayed(snatch) > 0 && shouldShowDailyNudge(snatch);

  return (
    <div className="relative overflow-x-hidden px-4 pb-8 pt-5">
      <button
        type="button"
        aria-label={t("homeSettingsOpen")}
        aria-expanded={settingsOpen}
        onClick={() => {
          haptic(10);
          setSettingsOpen(true);
        }}
        className="tl-icon-btn absolute right-3 top-3 z-20 text-[color:var(--ink)] transition active:scale-95"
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
          {earnedFlex ? (
            <span
              className="mb-1 inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[color:var(--death-ink)]"
              style={{
                background:
                  earnedFlex.id === "foothold" && factionTint
                    ? factionTint.color
                    : earnedFlex.id === "first_win"
                      ? "var(--accent)"
                      : "#5a534c",
              }}
            >
              {earnedFlex.id === "foothold" && factionTint ? (
                <span
                  className="inline-block h-2 w-2 shrink-0"
                  style={{ background: "#fff" }}
                  aria-hidden
                />
              ) : null}
              {t(earnedFlex.nameKey)}
            </span>
          ) : prestige.titleId ? (
            <span
              className="mb-1 font-prestige px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[color:var(--death-ink)]"
              style={{
                background:
                  getPrestigeItem(prestige.titleId)?.accent ?? "#3ee08a",
              }}
            >
              {t(getPrestigeItem(prestige.titleId)!.nameKey)}
            </span>
          ) : null}
        </div>
        <p
          className="mt-2 flex items-center gap-2 truncate text-[14px] font-semibold text-[color:var(--ink)]"
          suppressHydrationWarning
        >
          {factionTint ? (
            <span
              className="inline-block h-2.5 w-2.5 shrink-0"
              style={{ background: factionTint.color }}
              aria-hidden
            />
          ) : null}
          {profileReady ? profile.displayName : "\u00a0"}
        </p>
      </section>

      <section className="panel relative mt-4 overflow-hidden px-4 py-4">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(62,224,138,0.1),transparent_60%)]"
        />
        <p className="eyebrow relative flex items-center gap-1">
          <span className="text-[color:var(--accent)]">
            <LifeMark size={12} />
          </span>
          {t("homeRemainingLabel")}
        </p>
        <p
          className={`relative mt-1 font-mono text-xl font-semibold tabular-nums ${
            life.isDead
              ? "text-[color:var(--danger)]"
              : "text-[color:var(--accent)]"
          }`}
        >
          {!life.ready
            ? t("lifeSyncing")
            : life.isDead
              ? t("lifeChipEmpty")
              : (
                  <LifeClockText
                    className="font-mono text-xl font-semibold tabular-nums"
                    enabled={life.ready && !life.isDead}
                  />
                )}
        </p>
      </section>

      <Link
        href="/snatch"
        prefetch={false}
        data-testid="home-daily-snatch"
        onClick={() => {
          unlockGameAudio();
          playGameSfx("tabSwitch");
          haptic(12);
          emitTabReset("snatch");
        }}
        className={`tl-card mt-4 flex min-h-16 items-center gap-3 px-4 py-4 text-left transition active:scale-[0.99] ${
          snatchMatchesPlayed(snatch) === 0
            ? "bg-[color:var(--accent)]/12 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_55%,transparent)]"
            : ""
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className="block font-display text-xl tracking-[0.04em] text-[color:var(--ink)]">
            {habitCta}
          </span>
          <span className="mt-0.5 block text-[12px] font-semibold text-[color:var(--ink)]/75">
            {dailyNudge ? t("hitRemindBanner") : habitHint}
            {!dailyNudge &&
            snatch.lastOutcome === "lose" &&
            snatch.lastOppName
              ? ` · ${snatch.lastOppName}`
              : ""}
          </span>
        </span>
        <span className="btn-primary shrink-0 min-h-12 px-4 text-[15px]">
          {t("navSnatch")}
        </span>
      </Link>

      <section className="relative mt-4" data-home-rankings>
        <div className="flex items-baseline justify-between gap-2">
          <p className="eyebrow">{t("homeRankingsTitle")}</p>
          <p className="font-mono text-[10px] text-[color:var(--ink)]/50">
            {t("homeRankingsOfficial")}
          </p>
        </div>
        {/* Extra side gutter so Home page drag misses the inner ranking scroll. */}
        <div className="mt-2 mx-4" data-ranking-gutter>
        {rankingsLoading ? (
          <div
            className="tl-card space-y-2 px-3 py-3"
            aria-busy="true"
            aria-label={t("investLoading")}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="tl-skel h-8" />
            ))}
          </div>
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
            viewportRows={5}
          />
        )}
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

      <HitGameHome snatch={snatch} hourlyIncomeT={incomeT} />

      {settingsOpen && active ? (
        createPortal(
        <div
          className="fixed inset-0 z-[70] flex min-h-0 flex-col items-end justify-end pt-[calc(env(safe-area-inset-top)+2.75rem)] pb-[calc(var(--app-bottom-nav-h,3.25rem)+0.35rem)]"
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
          <div className="tl-sheet relative z-[1] flex max-h-full min-h-0 w-full max-w-[390px] flex-col">
            <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-3">
              <p className="font-display text-xl tracking-[0.06em] text-[color:var(--ink)]">
                {t("homeSettingsTitle")}
              </p>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="tl-icon-btn min-h-9 w-auto min-w-9 px-3 text-[12px] font-semibold"
              >
                {t("homeSettingsClose")}
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3 pb-12">
              {/* 1. Name */}
              <div>
                <p className="eyebrow text-[color:var(--accent)]">
                  {t("homeSettingsName")}
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    maxLength={16}
                    className="tl-input min-h-12 min-w-0 flex-1 text-[15px]"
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
                    className="btn-primary shrink-0 min-h-12 px-4 text-[14px]"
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

              <div className="tl-group">
                <div className="tl-group-row">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                      {t("homeSettingsLangJa")}
                    </p>
                    <p className="mt-0.5 text-[12px] leading-snug text-[color:var(--ink)]/70">
                      {t("homeSettingsLangJaHint")}
                    </p>
                  </div>
                  <IosToggle
                    on={locale === "ja"}
                    onChange={(on) => setLocale(on ? "ja" : "en")}
                    label={t("homeSettingsLang")}
                  />
                </div>
              </div>

              {(bgm.muted || bgm.sfxMuted) && (
                <button
                  type="button"
                  onClick={() => {
                    haptic(12);
                    bgm.enableSound();
                  }}
                  className="btn-primary min-h-12 w-full text-[15px]"
                >
                  {t("audioEnableCta")}
                </button>
              )}
              {bgm.envWarning === "no-output" ? (
                <p role="status" className="text-[12px] text-[color:var(--ink)]/80">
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

              <div className="tl-group">
                <div className="tl-group-row">
                  <p className="min-w-0 text-[15px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsBgm")}
                  </p>
                  <IosToggle
                    on={!bgm.muted}
                    onChange={(on) => {
                      bgm.unlock();
                      bgm.setMuted(!on);
                    }}
                    label={t("homeSettingsBgm")}
                  />
                </div>
                <div className="tl-group-row">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                      {t("homeSettingsBgmVolume")}
                    </p>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={1}
                      value={bgm.bgmVolume}
                      disabled={bgm.muted}
                      aria-label={t("homeSettingsBgmVolume")}
                      className="tl-slider mt-2"
                      onChange={(e) => {
                        const level = Number(e.target.value) as AudioLevel;
                        bgm.unlock();
                        bgm.setBgmVolume(level);
                        haptic(8);
                      }}
                    />
                  </div>
                </div>
                <div className="tl-group-row">
                  <p className="min-w-0 text-[15px] font-semibold text-[color:var(--ink)]">
                    {t("homeSettingsSfx")}
                  </p>
                  <IosToggle
                    on={!bgm.sfxMuted}
                    onChange={(on) => {
                      bgm.unlock();
                      bgm.setSfxMuted(!on);
                    }}
                    label={t("homeSettingsSfx")}
                  />
                </div>
                <div className="tl-group-row">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                      {t("homeSettingsSfxVolume")}
                    </p>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={1}
                      value={bgm.sfxVolume}
                      disabled={bgm.sfxMuted}
                      aria-label={t("homeSettingsSfxVolume")}
                      className="tl-slider mt-2"
                      onChange={(e) => {
                        const level = Number(e.target.value) as AudioLevel;
                        bgm.unlock();
                        bgm.setSfxVolume(level);
                        playGameSfx("uiSoft");
                        haptic(8);
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="tl-group">
                <div className="tl-group-row">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                      {t("homeSettingsTradeConfirm")}
                    </p>
                    <p className="mt-0.5 text-[12px] leading-snug text-[color:var(--ink)]/70">
                      {t("homeSettingsTradeConfirmHint")}
                    </p>
                  </div>
                  <IosToggle
                    on={tradeConfirm}
                    onChange={(on) => {
                      setTradeConfirm(on);
                      writeTradeConfirmEnabled(on);
                    }}
                    label={t("homeSettingsTradeConfirm")}
                  />
                </div>
                <div className="tl-group-row">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                      {t("hitRemindTitle")}
                    </p>
                    <p className="mt-0.5 text-[12px] leading-snug text-[color:var(--ink)]/70">
                      {t("hitRemindHint")}
                    </p>
                  </div>
                  <IosToggle
                    on={remindOn}
                    onChange={(on) => {
                      setRemindOn(on);
                      writeRemindEnabled(on);
                    }}
                    label={t("hitRemindTitle")}
                  />
                </div>
              </div>

              <SettingsReleaseBlock />

              {/* 5. Demo inventory — hidden in production */}
              {process.env.NODE_ENV === "development" ? (
              <div className="tl-card px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="eyebrow">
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
                    className="btn-steel min-h-11 flex-1 text-[11px]"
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
                    className="btn-primary min-h-11 flex-1 text-[11px]"
                  >
                    {t("homeSettingsInsuranceGive")}
                  </button>
                </div>
              </div>
              ) : null}

              {process.env.NODE_ENV === "development" ? (
              <div className="tl-card px-3 py-2.5">
                <p className="eyebrow text-[color:var(--accent)]">
                  {t("territoryDevWipeTitle")}
                </p>
                <p className="mt-1 text-[11px] text-[color:var(--haze)]">
                  {t("territoryDevWipeHint")}
                </p>
                <button
                  type="button"
                  className="btn-steel mt-2 min-h-11 w-full text-[12px]"
                  onClick={() => {
                    if (!wipeArmed) {
                      setWipeArmed(true);
                      window.setTimeout(() => setWipeArmed(false), 4000);
                      return;
                    }
                    wipeLocalTimeLeakData();
                    window.setTimeout(() => window.location.reload(), 450);
                  }}
                >
                  {t("territoryDevWipeCta")}
                </button>
                {wipeArmed ? (
                  <p
                    role="status"
                    className="mt-1.5 text-center text-[12px] font-semibold text-[color:var(--danger)]"
                  >
                    {t("territoryDevWipeArm")}
                  </p>
                ) : null}
              </div>
              ) : null}

              <div className="tl-card px-3 py-3">
                <p className="eyebrow">{t("hitLegalTitle")}</p>
                <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-[color:var(--ink)]/85">
                  {t("hitLegalAll")}
                </p>
                <p className="mt-3 font-mono text-[11px] tabular-nums text-[color:var(--ink)]/55">
                  {t("aboutVersion", { v: "0.1.0" })}
                </p>
              </div>
            </div>
          </div>
        </div>,
        settingsPortal ?? document.body
      )
      ) : null}
    </div>
  );
}
