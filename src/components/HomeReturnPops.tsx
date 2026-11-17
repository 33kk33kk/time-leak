"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import { LifeMark } from "@/components/LifeMark";
import type { InventoryItemId } from "@/lib/inventory";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  loginWeekTrack,
  pickLoginReward,
  weekDayFromStreak,
} from "@/lib/loginStreak";
import { levelBand, readInternalLevel } from "@/lib/playerProfile";

const ITEM_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  abyss_stake_90: "itemAbyssStake",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
  future_eye: "itemFutureEye",
  time_pact: "itemTimePact",
};

const ITEM_WHY: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "homeLoginWhyInsurance",
  abyss_stake_90: "homeLoginWhyAbyss",
  dividend_cap_extend: "homeLoginWhyCap",
  dividend_boost: "homeLoginWhyBoost",
  future_eye: "homeLoginWhyEye",
  time_pact: "homeLoginWhyPact",
};

export type IdleClaimPrompt = {
  accruedT: number;
  capT: number;
  full: boolean;
};

export type HomeReturnPopsProps = {
  loginReward: {
    streak: number;
    itemId: InventoryItemId;
    amount: number;
  } | null;
  onDismissLogin: () => void;
  /** Pending claim prompt shown only on cold launch / splash-resume. */
  idleClaim: IdleClaimPrompt | null;
  onClaimIdle: () => void;
  /** Rewarded ad (mock) then 2× idle claim. */
  onClaimIdleAd: () => Promise<boolean>;
  claimDisabled?: boolean;
  claimedDividendT: number | null;
  onDismissDividend: () => void;
  rankChips: string[];
  onDismissRank: () => void;
  remainingTimeT: number;
  /** False while Home is keep-alive-hidden — do not cover Snatch/Invest/Territory. */
  visible?: boolean;
};

export function HomeReturnPops({
  loginReward,
  onDismissLogin,
  idleClaim,
  onClaimIdle,
  onClaimIdleAd,
  claimDisabled = false,
  claimedDividendT,
  onDismissDividend,
  rankChips,
  onDismissRank,
  remainingTimeT,
  visible = true,
}: HomeReturnPopsProps) {
  const { t, locale } = useI18n();
  const [adWatching, setAdWatching] = useState(false);
  /** Mid cold-start morph: LaunchSplash sets data-splash-return-pops at ~2/3 fade. */
  const [aboveSplash, setAboveSplash] = useState(false);
  const [splashActive, setSplashActive] = useState(false);
  const [tutorialActive, setTutorialActive] = useState(false);
  /** Portal out of LaunchSplash opacity layer so mid-morph pops aren't faded to 0. */
  const [portalEl, setPortalEl] = useState<Element | null>(null);

  useEffect(() => {
    setPortalEl(document.querySelector(".phone-frame"));
    const sync = () => {
      setAboveSplash(
        document.documentElement.dataset.splashReturnPops === "1"
      );
      setSplashActive(document.documentElement.dataset.splashActive === "1");
      setTutorialActive(
        document.documentElement.dataset.tutorialActive === "1"
      );
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        "data-splash-return-pops",
        "data-splash-active",
        "data-tutorial-active",
      ],
    });
    return () => obs.disconnect();
  }, []);

  const hasIdle =
    idleClaim != null && idleClaim.accruedT >= 1 && claimedDividendT == null;
  const hasClaimed =
    claimedDividendT != null && claimedDividendT > 0;

  const week = useMemo(() => {
    if (!loginReward) return null;
    const band = levelBand(readInternalLevel());
    const days = loginWeekTrack(loginReward.streak, band);
    const tomorrow = pickLoginReward(loginReward.streak + 1, band);
    return {
      days,
      todayDay: weekDayFromStreak(loginReward.streak),
      tomorrow,
    };
  }, [loginReward]);

  if (
    !visible ||
    (!loginReward &&
      !hasIdle &&
      !hasClaimed &&
      rankChips.length === 0)
  ) {
    return null;
  }

  // Hide until ~2/3 morph (or splash finished) — avoid pops over the hold logo.
  if (splashActive && !aboveSplash) {
    return null;
  }
  if (tutorialActive) {
    return null;
  }

  // z-110 clears LaunchSplash (z-100); outer pointer-events-none keeps nav locked under splash.
  const node = (
    <div
      className={`pointer-events-none fixed inset-0 flex items-center justify-center px-3 ${
        aboveSplash ? "z-[110]" : "z-[60]"
      }`}
      data-home-return-pops
    >
      {loginReward && week ? (
        <div className="pointer-events-auto relative flex h-full w-full max-w-[390px] flex-col items-center justify-center pb-[calc(var(--app-bottom-nav-h,3.25rem)+0.35rem)] pt-1">
          <div
            className="absolute inset-0 bg-black/55"
            aria-hidden
          />
          <div
            role="dialog"
            aria-labelledby="login-reward-title"
            data-login-reward
            className="tl-reward relative z-[1] max-h-[min(72dvh,500px)] w-full overflow-y-auto px-3 py-3"
          >
            <p
              id="login-reward-title"
              className="text-[11px] font-bold tracking-[0.18em] text-[color:var(--accent)]"
            >
              {t("homeLoginRewardTitle")}
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[color:var(--ink)]">
              {t("homeLoginRewardLead", { streak: loginReward.streak })}
            </p>
            <p className="mt-0.5 text-[10px] text-[color:var(--ink)]/55">
              {t("homeLoginWeekHint")}
            </p>

            <div className="mt-2.5 grid grid-cols-7 gap-1" aria-hidden>
              {week.days.map((d) => (
                <div
                  key={d.day}
                  data-today={d.isToday ? "1" : undefined}
                  data-tomorrow={d.isTomorrow ? "1" : undefined}
                  data-claimed={d.claimed ? "1" : undefined}
                  className="tl-reward-cell flex min-h-10 flex-col items-center justify-center rounded-[4px] py-1 text-center"
                >
                  <span className="font-mono text-[11px] font-bold tabular-nums">
                    {d.day}
                  </span>
                  <span className="text-[8px] font-bold leading-none">
                    {d.isToday
                      ? t("homeLoginToday")
                      : d.isTomorrow
                        ? t("homeLoginTomorrow")
                        : d.claimed
                          ? "✓"
                          : ""}
                  </span>
                </div>
              ))}
            </div>

            <ul className="mt-2 flex flex-col gap-0.5">
              {week.days.map((d) => (
                <li
                  key={d.day}
                  data-today={d.isToday ? "1" : undefined}
                  data-tomorrow={d.isTomorrow ? "1" : undefined}
                  className={`tl-reward-day flex items-start gap-2 rounded-[6px] px-2 py-1 ${
                    d.claimed && !d.isToday ? "opacity-55" : ""
                  }`}
                >
                  <span className="mt-0.5 w-11 shrink-0 font-mono text-[10px] font-bold tabular-nums text-[color:var(--ink)]/70">
                    {t("homeLoginDayN", { n: d.day })}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold text-[color:var(--ink)]">
                      {t(ITEM_NAME[d.itemId])} ×{d.amount}
                    </p>
                    <p className="text-[10px] leading-snug text-[color:var(--ink)]/65">
                      {t(ITEM_WHY[d.itemId])}
                    </p>
                  </div>
                  {d.isToday ? (
                    <span className="shrink-0 bg-[color:var(--accent)] px-1.5 py-0.5 text-[9px] font-bold text-[color:var(--death-ink)]">
                      {t("homeLoginToday")}
                    </span>
                  ) : d.isTomorrow ? (
                    <span className="shrink-0 border border-dashed border-[color:var(--accent)]/80 px-1.5 py-0.5 text-[9px] font-bold text-[color:var(--accent)]">
                      {t("homeLoginTomorrow")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>

            <p className="mt-2 text-center text-[12px] font-semibold text-[color:var(--accent)]">
              {week.todayDay === 7
                ? t("homeLoginTomorrowWrap", {
                    item: t(ITEM_NAME[week.tomorrow.itemId]),
                  })
                : t("homeLoginTomorrowHint", {
                    item: t(ITEM_NAME[week.tomorrow.itemId]),
                  })}
            </p>

            <button
              type="button"
              onClick={onDismissLogin}
              className="btn-primary mt-2.5 min-h-11 w-full text-sm"
            >
              {t("homeLoginRewardCollect")}
            </button>
          </div>
        </div>
      ) : (
      <div className="pointer-events-auto flex w-full max-w-[390px] flex-col gap-2">
        {hasIdle && idleClaim ? (
          <div
            role="dialog"
            aria-label={t("homeIdleTitle")}
            className="tl-modal px-3 py-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold tracking-wide text-[color:var(--gain)]">
                {t("homeIdleTitle")}
              </p>
              {idleClaim.full ? (
                <span className="text-[10px] font-bold text-[color:var(--danger)]">
                  {t("homeIdleFull")}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[12px] text-[color:var(--ink)]">
              {t("homeIdleReturnHint")}
            </p>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-[color:var(--ink)]/80">
                  {t("homeIdleAccrued")}
                </p>
                <p className="mt-0.5 flex items-center gap-1 font-mono text-xl font-semibold tabular-nums text-[color:var(--accent)]">
                  <LifeMark size={16} />
                  {formatDurationSeconds(idleClaim.accruedT, locale)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold text-[color:var(--ink)]/80">
                  {t("homeIdleCap")}
                </p>
                <p className="mt-0.5 font-mono text-sm tabular-nums text-[color:var(--ink)]">
                  {formatDurationSeconds(idleClaim.capT, locale)}
                </p>
              </div>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--surface)]">
              <div
                className="h-full bg-[color:var(--accent)]"
                style={{
                  width: `${Math.min(
                    100,
                    idleClaim.capT > 0
                      ? (idleClaim.accruedT / idleClaim.capT) * 100
                      : 0
                  )}%`,
                }}
              />
            </div>
            {adWatching ? (
              <div className="mt-3 rounded-[var(--radius-sm)] bg-[color:var(--bg-2)] px-3 py-4 text-center">
                <p className="text-[11px] font-bold tracking-wide text-[color:var(--accent)]">
                  {t("homeIdleAdMock")}
                </p>
                <p className="mt-2 text-[13px] font-semibold text-[color:var(--ink)]">
                  {t("homeIdleAdWatching")}
                </p>
              </div>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={claimDisabled}
                  onClick={onClaimIdle}
                  className="btn-steel min-h-11 w-full text-sm disabled:opacity-40"
                >
                  {t("homeIdleClaim")}
                </button>
                <p className="text-center text-[11px] font-semibold text-[color:var(--ink)]/70">
                  {t("homeIdleAfter", {
                    amount: formatDurationSeconds(
                      remainingTimeT + idleClaim.accruedT,
                      locale
                    ),
                  })}
                </p>
                <button
                  type="button"
                  disabled={claimDisabled}
                  onClick={() => {
                    if (claimDisabled || adWatching) return;
                    setAdWatching(true);
                    void onClaimIdleAd().finally(() => setAdWatching(false));
                  }}
                  className="btn-primary min-h-11 w-full text-sm disabled:opacity-40"
                >
                  {t("homeIdleClaimAd")}
                </button>
                <p className="text-center text-[11px] font-semibold text-[color:var(--ink)]/70">
                  {t("homeIdleAfter", {
                    amount: formatDurationSeconds(
                      remainingTimeT + idleClaim.accruedT * 2,
                      locale
                    ),
                  })}
                </p>
                <p className="text-center text-[11px] leading-relaxed text-[color:var(--ink)]/60">
                  {t("currencyAdOptional")}
                </p>
              </div>
            )}
          </div>
        ) : null}

        {hasClaimed ? (
          <div
            role="status"
            className="tl-toast px-3 py-2.5"
          >
            <p className="text-[13px] font-semibold text-[color:var(--gain)]">
              {t("homeIdleClaimed", {
                amount: formatDurationSeconds(claimedDividendT!, locale),
              })}
            </p>
            <button
              type="button"
              onClick={onDismissDividend}
              className="mt-2 min-h-9 w-full border border-[color:var(--line)] text-[12px] font-bold text-[color:var(--ink)]"
            >
              OK
            </button>
          </div>
        ) : null}

        {rankChips.length > 0 ? (
          <button
            type="button"
            onClick={onDismissRank}
            className="flex flex-wrap gap-1.5 border border-[color:var(--ink)]/30 bg-[color:var(--surface-strong)] px-2.5 py-2 text-left"
          >
            {rankChips.map((chip) => (
              <span
                key={chip}
                className="bg-[color:var(--accent)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--death-ink)]"
              >
                {chip}
              </span>
            ))}
          </button>
        ) : null}
      </div>
      )}
    </div>
  );

  if (!portalEl) return node;
  return createPortal(node, portalEl);
}

export default HomeReturnPops;
