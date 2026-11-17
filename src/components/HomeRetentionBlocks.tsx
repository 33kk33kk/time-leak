"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { HomeReturnPops } from "@/components/HomeReturnPops";
import { HomeInventoryPanel } from "@/components/HomeInventoryPanel";
import { BestSnatchPanel } from "@/components/BestSnatchPanel";
import {
  claimIdleDividends,
  clearClaimToast,
  idleCapT,
  isIdleCapFull,
  readIdleDividendState,
  touchOnlinePresence,
  type IdleDividendState,
} from "@/lib/idleDividends";
import { playMockRewardedAd } from "@/lib/mockRewardedAd";
import {
  emptyActiveBuffs,
  emptyInventoryCounts,
  grantMockAdInventory,
  readActiveBuffs,
  readFutureEyeTip,
  readInventory,
  useCapExtend,
  useDividendBoost,
  useFutureEye,
  useTimePact,
  type ActiveBuffs,
  type InventoryCounts,
  type InventoryItemId,
} from "@/lib/inventory";
import {
  claimDailyLogin,
  clearLoginToast,
  peekLoginToast,
} from "@/lib/loginStreak";
import { listBestSnatch, type BestSnatchEntry } from "@/lib/bestSnatch";
import { addLifetimeEarnedT } from "@/lib/playerProfile";
import { consumeRankDelta } from "@/lib/rankMemory";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import type { MessageKey } from "@/lib/i18n/messages";

const ITEM_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  abyss_stake_90: "itemAbyssStake",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
  future_eye: "itemFutureEye",
  time_pact: "itemTimePact",
};

/** Cold-open: only prompt if last online checkpoint is at least this old. */
const COLD_RETURN_GAP_MS = 30_000;

/** One cold-offer per JS session (survives SPA Home remounts). */
let didColdIdleOffer = false;
let didColdRankOffer = false;

export type HomeRetentionBlocksProps = {
  hourlyIncomeT: number;
  assetsRank: number | null;
  snatchRank: number | null;
  /** False while Home pane is keep-alive-hidden — pause soft ticks. */
  active?: boolean;
};

export function HomeRetentionBlocks({
  hourlyIncomeT,
  assetsRank,
  snatchRank,
  active = true,
}: HomeRetentionBlocksProps) {
  const { t } = useI18n();
  const life = useLife();
  const [idle, setIdle] = useState<IdleDividendState | null>(null);
  // SSR-safe zeros — hydrate from localStorage after mount.
  const [counts, setCounts] = useState<InventoryCounts>(() =>
    emptyInventoryCounts()
  );
  const [buffs, setBuffs] = useState<ActiveBuffs>(() => emptyActiveBuffs());
  const [invFlash, setInvFlash] = useState<string | null>(null);
  const [best, setBest] = useState<BestSnatchEntry[]>([]);
  const [loginToast, setLoginToast] = useState<ReturnType<
    typeof peekLoginToast
  >>(null);
  const [claimToastT, setClaimToastT] = useState<number | null>(null);
  const [rankChips, setRankChips] = useState<string[]>([]);
  /** Claim sheet only on cold launch / splash-resume — never mid-session nav. */
  const [showIdleClaim, setShowIdleClaim] = useState(false);

  const refreshInv = useCallback(() => {
    setCounts(readInventory());
    setBuffs(readActiveBuffs());
  }, []);

  const applyRankDeltaOnce = useCallback(() => {
    if (didColdRankOffer) return;
    if (assetsRank == null && snatchRank == null) return;
    didColdRankOffer = true;
    const delta = consumeRankDelta({
      assetsRank,
      snatchRank,
    });
    const chips: string[] = [];
    if (delta.assetsDelta != null && delta.assetsDelta !== 0) {
      chips.push(
        t(
          delta.assetsDelta > 0 ? "homeRankDeltaUp" : "homeRankDeltaDown",
          { n: Math.abs(delta.assetsDelta) }
        )
      );
    }
    if (delta.snatchDelta != null && delta.snatchDelta !== 0) {
      chips.push(
        t(
          delta.snatchDelta > 0
            ? "homeRankDeltaSnatchUp"
            : "homeRankDeltaSnatchDown",
          { n: Math.abs(delta.snatchDelta) }
        )
      );
    }
    setRankChips(chips);
  }, [assetsRank, snatchRank, t]);

  // Login + presence while Home is visible. Do not open idle/rank pops here.
  useEffect(() => {
    if (!life.ready || !active) return;
    const claim = claimDailyLogin();
    const toast = peekLoginToast();
    if (claim.claimed || toast) setLoginToast(toast);
    if (claim.claimed) {
      unlockGameAudio();
      playGameSfx("loginReward");
    }

    const accrued = touchOnlinePresence(hourlyIncomeT);
    setIdle(accrued);
    if (accrued.pendingClaimToastT != null && accrued.pendingClaimToastT > 0) {
      clearClaimToast();
    }

    setBest(listBestSnatch());
    refreshInv();
  }, [life.ready, active, hourlyIncomeT, refreshInv]);

  // Cold document open / splash-resume — once per JS session. Not tab switches.
  useEffect(() => {
    if (!life.ready || didColdIdleOffer) return;
    didColdIdleOffer = true;
    const before = readIdleDividendState();
    const gap = Date.now() - before.lastOnlineAtMs;
    const accrued = touchOnlinePresence(hourlyIncomeT);
    setIdle(accrued);
    if (gap >= COLD_RETURN_GAP_MS && accrued.accruedT >= 1) {
      setShowIdleClaim(true);
    }
  }, [life.ready, hourlyIncomeT]);

  // Rank chips share launch window: first Home with rank data, not mid-session.
  useEffect(() => {
    if (!life.ready || !active) return;
    applyRankDeltaOnce();
  }, [life.ready, active, applyRankDeltaOnce]);

  // Soft online presence tick while Home pane is visible.
  useEffect(() => {
    if (!life.ready || !active) return;
    const id = window.setInterval(() => {
      setIdle(touchOnlinePresence(hourlyIncomeT));
      setBuffs(readActiveBuffs());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [life.ready, active, hourlyIncomeT]);

  // Leaving Home closes launch overlays — they must not follow Snatch / 遊び方.
  useEffect(() => {
    if (!active) {
      setShowIdleClaim(false);
      setRankChips([]);
    }
  }, [active]);

  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "home") {
        didColdRankOffer = true;
        setShowIdleClaim(false);
        return;
      }
      setShowIdleClaim(false);
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, []);

  const cap = useMemo(
    () => idleCapT(hourlyIncomeT),
    [hourlyIncomeT, buffs.capExtendUntilMs, buffs.capExtendExtraHours]
  );
  const accrued = idle?.accruedT ?? 0;
  const full = isIdleCapFull(hourlyIncomeT);

  const finishIdleClaim = (claimedT: number, state: IdleDividendState) => {
    setIdle(state);
    setShowIdleClaim(false);
    if (claimedT > 0) {
      unlockGameAudio();
      playGameSfx("dividendClaim");
      life.adjustLifeSeconds(claimedT);
      addLifetimeEarnedT(claimedT);
      setClaimToastT(claimedT);
    }
  };

  const onClaim = () => {
    const { claimedT, state } = claimIdleDividends(hourlyIncomeT, Date.now(), 1);
    finishIdleClaim(claimedT, state);
  };

  const onClaimAd = async () => {
    const watched = await playMockRewardedAd();
    if (!watched) return false;
    const { claimedT, state } = claimIdleDividends(hourlyIncomeT, Date.now(), 2);
    finishIdleClaim(claimedT, state);
    return true;
  };

  const onUseItem = (id: InventoryItemId) => {
    let ok = false;
    if (id === "dividend_cap_extend") ok = useCapExtend();
    if (id === "dividend_boost") ok = useDividendBoost();
    if (id === "time_pact") ok = useTimePact();
    if (id === "future_eye") {
      if (readFutureEyeTip()) {
        setInvFlash(t("investFutureEyeArmed", { asset: "—", dir: "…" }));
        refreshInv();
        return;
      }
      ok = useFutureEye() != null;
    }
    refreshInv();
    if (ok) {
      setInvFlash(t("homeInventoryUsed", { item: t(ITEM_NAME[id]) }));
      setIdle(touchOnlinePresence(hourlyIncomeT));
    }
  };

  const onAdGrant = () => {
    grantMockAdInventory();
    refreshInv();
    setInvFlash(t("itemAdGrantDone"));
  };

  return (
    <div className="contents">
      <HomeReturnPops
        visible={active}
        loginReward={loginToast}
        onDismissLogin={() => {
          clearLoginToast();
          setLoginToast(null);
        }}
        idleClaim={
          showIdleClaim && accrued >= 1
            ? { accruedT: accrued, capT: cap, full }
            : null
        }
        onClaimIdle={onClaim}
        onClaimIdleAd={onClaimAd}
        claimDisabled={life.isDead}
        claimedDividendT={claimToastT}
        onDismissDividend={() => {
          clearClaimToast();
          setClaimToastT(null);
        }}
        rankChips={rankChips}
        onDismissRank={() => setRankChips([])}
        remainingTimeT={Math.floor(life.remainingTimeT)}
      />

      <HomeInventoryPanel
        counts={counts}
        buffs={buffs}
        onUse={onUseItem}
        onAdGrant={
          process.env.NODE_ENV === "development" ? onAdGrant : undefined
        }
        flash={invFlash}
      />

      <BestSnatchPanel entries={best} onChange={() => setBest(listBestSnatch())} />
    </div>
  );
}

export default HomeRetentionBlocks;
