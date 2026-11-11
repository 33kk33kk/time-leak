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
  readActiveBuffs,
  readInventory,
  useCapExtend,
  useDividendBoost,
  type ActiveBuffs,
  type InventoryCounts,
  type InventoryItemId,
} from "@/lib/inventory";
import {
  claimDailyLogin,
  clearLoginToast,
  peekLoginToast,
  readLoginStreak,
} from "@/lib/loginStreak";
import { listBestSnatch, type BestSnatchEntry } from "@/lib/bestSnatch";
import { addLifetimeEarnedT } from "@/lib/playerProfile";
import { consumeRankDelta } from "@/lib/rankMemory";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import type { MessageKey } from "@/lib/i18n/messages";

const ITEM_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
};

/** Cold-open: only prompt if last online checkpoint is at least this old. */
const COLD_RETURN_GAP_MS = 30_000;

/** One cold-offer per JS session (survives SPA Home remounts). */
let didColdIdleOffer = false;

export type HomeRetentionBlocksProps = {
  hourlyIncomeT: number;
  assetsRank: number | null;
  snatchRank: number | null;
};

export function HomeRetentionBlocks({
  hourlyIncomeT,
  assetsRank,
  snatchRank,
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
  const [streak, setStreak] = useState(0);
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

  // Login claim + idle accrue + rank delta on Home enter.
  useEffect(() => {
    if (!life.ready) return;
    const claim = claimDailyLogin();
    setStreak(readLoginStreak().streak);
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
  }, [life.ready, hourlyIncomeT, assetsRank, snatchRank, t, refreshInv]);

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

  // Soft online presence tick while Home is open (silent — no claim sheet).
  useEffect(() => {
    if (!life.ready) return;
    const id = window.setInterval(() => {
      setIdle(touchOnlinePresence(hourlyIncomeT));
      setBuffs(readActiveBuffs());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [life.ready, hourlyIncomeT]);

  // Live return while Home is mounted.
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
    refreshInv();
    if (ok) {
      setInvFlash(
        t("homeInventoryUsed", { item: t(ITEM_NAME[id]) })
      );
      setIdle(touchOnlinePresence(hourlyIncomeT));
    }
  };

  return (
    <>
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

      <section className="mt-3 border border-[color:var(--gain)]/50 bg-[color:var(--gain)]/10 px-2.5 py-2">
        <p className="text-[12px] font-bold text-[color:var(--gain)]">
          {t("homeShieldOn")}
        </p>
        <p className="mt-0.5 text-[11px] text-[color:var(--ink)]">
          {t("homeShieldHint")}
          {streak > 0 ? (
            <span className="ml-2 text-[color:var(--accent)]">
              {t("homeLoginStreak", { streak })}
            </span>
          ) : null}
        </p>
      </section>

      <HomeInventoryPanel
        counts={counts}
        buffs={buffs}
        onUse={onUseItem}
        flash={invFlash}
      />

      <BestSnatchPanel entries={best} onChange={() => setBest(listBestSnatch())} />
    </>
  );
}

export default HomeRetentionBlocks;
