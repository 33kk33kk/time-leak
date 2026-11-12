"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  consumeIdleReturnPending,
  peekIdleReturnPending,
  subscribeIdleReturn,
  suppressIdleClaimPrompt,
} from "@/lib/idleReturnSignal";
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
  /** Claim sheet only after resume / focus-from-away — never a permanent Home tab. */
  const [showIdleClaim, setShowIdleClaim] = useState(false);
  const hourlyRef = useRef(hourlyIncomeT);
  hourlyRef.current = hourlyIncomeT;

  const refreshInv = useCallback(() => {
    setCounts(readInventory());
    setBuffs(readActiveBuffs());
  }, []);

  const tryShowReturnClaim = useCallback(() => {
    const state = touchOnlinePresence(hourlyRef.current);
    setIdle(state);
    setBuffs(readActiveBuffs());
    if (state.accruedT >= 1) setShowIdleClaim(true);
  }, []);

  // Login claim + idle accrue + rank delta when Home is active.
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
      // only show after explicit claim; clear stale
      clearClaimToast();
    }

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
    setBest(listBestSnatch());
    refreshInv();

    // Consume a return latch that fired while on another tab.
    if (consumeIdleReturnPending()) {
      if (accrued.accruedT >= 1) setShowIdleClaim(true);
    }
  }, [life.ready, active, hourlyIncomeT, assetsRank, snatchRank, t, refreshInv]);

  // Cold document open after being offline — once per JS session.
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

  // Soft online presence tick while Home pane is visible.
  useEffect(() => {
    if (!life.ready || !active) return;
    const id = window.setInterval(() => {
      setIdle(touchOnlinePresence(hourlyIncomeT));
      setBuffs(readActiveBuffs());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [life.ready, active, hourlyIncomeT]);

  // Tab → Home default: dismiss transient claim sheets.
  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "home") return;
      setShowIdleClaim(false);
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, []);

  // Live return while Home is keep-alive-mounted (works even if pane hidden).
  useEffect(() => {
    if (!life.ready) return;
    return subscribeIdleReturn(() => {
      if (!peekIdleReturnPending()) return;
      if (!consumeIdleReturnPending()) return;
      tryShowReturnClaim();
    });
  }, [life.ready, tryShowReturnClaim]);

  const cap = useMemo(
    () => idleCapT(hourlyIncomeT),
    [hourlyIncomeT, buffs.capExtendUntilMs, buffs.capExtendExtraHours]
  );
  const accrued = idle?.accruedT ?? 0;
  const full = isIdleCapFull(hourlyIncomeT);

  const onClaim = () => {
    const { claimedT, state } = claimIdleDividends(hourlyIncomeT);
    setIdle(state);
    setShowIdleClaim(false);
    suppressIdleClaimPrompt();
    if (claimedT > 0) {
      unlockGameAudio();
      playGameSfx("dividendClaim");
      life.adjustLifeSeconds(claimedT);
      addLifetimeEarnedT(claimedT);
      setClaimToastT(claimedT);
    }
  };

  const onDismissIdle = () => {
    setShowIdleClaim(false);
    suppressIdleClaimPrompt();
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
        onDismissIdle={onDismissIdle}
        claimDisabled={life.isDead}
        claimedDividendT={claimToastT}
        onDismissDividend={() => {
          clearClaimToast();
          setClaimToastT(null);
        }}
        rankChips={rankChips}
        onDismissRank={() => setRankChips([])}
      />

      <HomeInventoryPanel
        counts={counts}
        buffs={buffs}
        onUse={onUseItem}
        onAdGrant={onAdGrant}
        flash={invFlash}
      />

      <BestSnatchPanel entries={best} onChange={() => setBest(listBestSnatch())} />
    </div>
  );
}

export default HomeRetentionBlocks;
