"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { InventoryItemId } from "@/lib/inventory";
import type { MessageKey } from "@/lib/i18n/messages";

const ITEM_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  abyss_stake_90: "itemAbyssStake",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
  future_eye: "itemFutureEye",
  time_pact: "itemTimePact",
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
  /** Pending claim prompt shown only on return-from-away (not a Home tab). */
  idleClaim: IdleClaimPrompt | null;
  onClaimIdle: () => void;
  onDismissIdle: () => void;
  claimDisabled?: boolean;
  claimedDividendT: number | null;
  onDismissDividend: () => void;
  rankChips: string[];
  onDismissRank: () => void;
};

export function HomeReturnPops({
  loginReward,
  onDismissLogin,
  idleClaim,
  onClaimIdle,
  onDismissIdle,
  claimDisabled = false,
  claimedDividendT,
  onDismissDividend,
  rankChips,
  onDismissRank,
}: HomeReturnPopsProps) {
  const { t, locale } = useI18n();
  /** Mid cold-start morph: LaunchSplash sets data-splash-return-pops at ~2/3 fade. */
  const [aboveSplash, setAboveSplash] = useState(false);
  const [splashActive, setSplashActive] = useState(false);
  /** Portal out of LaunchSplash opacity layer so mid-morph pops aren't faded to 0. */
  const [portalEl, setPortalEl] = useState<Element | null>(null);

  useEffect(() => {
    setPortalEl(document.querySelector(".phone-frame"));
    const sync = () => {
      setAboveSplash(
        document.documentElement.dataset.splashReturnPops === "1"
      );
      setSplashActive(document.documentElement.dataset.splashActive === "1");
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-splash-return-pops", "data-splash-active"],
    });
    return () => obs.disconnect();
  }, []);

  const hasIdle =
    idleClaim != null && idleClaim.accruedT >= 1 && claimedDividendT == null;
  const hasClaimed =
    claimedDividendT != null && claimedDividendT > 0;

  if (
    !loginReward &&
    !hasIdle &&
    !hasClaimed &&
    rankChips.length === 0
  ) {
    return null;
  }

  // Hide until ~2/3 morph (or splash finished) — avoid pops over the hold logo.
  if (splashActive && !aboveSplash) {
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
      <div className="pointer-events-auto flex w-full max-w-[390px] flex-col gap-2">
        {loginReward ? (
          <div
            role="status"
            className="border border-[color:var(--accent)] bg-[color:var(--surface-strong)] px-3 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
          >
            <p className="text-[11px] font-bold tracking-wide text-[color:var(--accent)]">
              {t("homeLoginRewardTitle")}
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[color:var(--ink)]">
              {t("homeLoginRewardBody", {
                streak: loginReward.streak,
                item: t(ITEM_NAME[loginReward.itemId]),
                amount: loginReward.amount,
              })}
            </p>
            <button
              type="button"
              onClick={onDismissLogin}
              className="mt-2 min-h-9 w-full bg-[color:var(--accent)] text-[12px] font-bold text-[color:var(--death-ink)]"
            >
              OK
            </button>
          </div>
        ) : null}

        {hasIdle && idleClaim ? (
          <div
            role="dialog"
            aria-label={t("homeIdleTitle")}
            className="border border-[color:var(--gain)]/70 bg-[color:var(--surface-strong)] px-3 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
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
                <p className="text-[10px] text-[color:var(--ink)]/80">
                  {t("homeIdleAccrued")}
                </p>
                <p className="font-mono text-lg tabular-nums text-[color:var(--accent)]">
                  {formatDurationSeconds(idleClaim.accruedT, locale)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-[color:var(--ink)]/80">
                  {t("homeIdleCap")}
                </p>
                <p className="font-mono text-sm tabular-nums text-[color:var(--ink)]">
                  {formatDurationSeconds(idleClaim.capT, locale)}
                </p>
              </div>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden bg-[color:var(--line)]">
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
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={onDismissIdle}
                className="min-h-10 flex-1 border border-[color:var(--line)] text-[12px] font-bold text-[color:var(--ink)]"
              >
                {t("homeIdleDismiss")}
              </button>
              <button
                type="button"
                disabled={claimDisabled}
                onClick={onClaimIdle}
                className="btn-primary min-h-10 flex-[1.4] text-sm disabled:opacity-40"
              >
                {t("homeIdleClaim")}
              </button>
            </div>
          </div>
        ) : null}

        {hasClaimed ? (
          <div
            role="status"
            className="border border-[color:var(--gain)] bg-[color:var(--surface-strong)] px-3 py-2.5"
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
    </div>
  );

  if (!portalEl) return node;
  return createPortal(node, portalEl);
}

export default HomeReturnPops;
