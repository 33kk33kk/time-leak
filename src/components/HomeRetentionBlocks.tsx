"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { HomeReturnPops } from "@/components/HomeReturnPops";
import { HomeInventoryPanel } from "@/components/HomeInventoryPanel";
import { BestSnatchPanel } from "@/components/BestSnatchPanel";
import { formatDurationSeconds } from "@/lib/formatDuration";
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
  const { t, locale } = useI18n();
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

  const refreshInv = useCallback(() => {
    setCounts(readInventory());
    setBuffs(readActiveBuffs());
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
  }, [life.ready, hourlyIncomeT, assetsRank, snatchRank, t, refreshInv]);

  // Soft online presence tick while Home is open.
  useEffect(() => {
    if (!life.ready) return;
    const id = window.setInterval(() => {
      setIdle(touchOnlinePresence(hourlyIncomeT));
      setBuffs(readActiveBuffs());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [life.ready, hourlyIncomeT]);

  const cap = useMemo(
    () => idleCapT(hourlyIncomeT),
    [hourlyIncomeT, buffs.capExtendUntilMs, buffs.capExtendExtraHours]
  );
  const accrued = idle?.accruedT ?? 0;
  const full = isIdleCapFull(hourlyIncomeT);

  const onClaim = () => {
    const { claimedT, state } = claimIdleDividends(hourlyIncomeT);
    setIdle(state);
    if (claimedT > 0) {
      unlockGameAudio();
      playGameSfx("dividendClaim");
      life.adjustLifeSeconds(claimedT);
      addLifetimeEarnedT(claimedT);
      setClaimToastT(claimedT);
    }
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

      <section className="panel relative mt-3 px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow">{t("homeIdleTitle")}</p>
          {full ? (
            <span className="text-[10px] font-bold text-[color:var(--danger)]">
              {t("homeIdleFull")}
            </span>
          ) : null}
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <div>
            <p className="text-[10px] text-[color:var(--ink)]/80">
              {t("homeIdleAccrued")}
            </p>
            <p className="font-mono text-lg tabular-nums text-[color:var(--accent)]">
              {formatDurationSeconds(accrued, locale)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-[color:var(--ink)]/80">
              {t("homeIdleCap")}
            </p>
            <p className="font-mono text-sm tabular-nums text-[color:var(--ink)]">
              {formatDurationSeconds(cap, locale)}
            </p>
          </div>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden bg-[color:var(--line)]">
          <div
            className="h-full bg-[color:var(--accent)]"
            style={{
              width: `${Math.min(100, cap > 0 ? (accrued / cap) * 100 : 0)}%`,
            }}
          />
        </div>
        <button
          type="button"
          disabled={accrued < 1 || life.isDead}
          onClick={onClaim}
          className="btn-primary mt-2 min-h-10 w-full text-sm disabled:opacity-40"
        >
          {accrued < 1 ? t("homeIdleEmpty") : t("homeIdleClaim")}
        </button>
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
