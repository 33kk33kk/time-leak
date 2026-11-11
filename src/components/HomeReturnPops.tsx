"use client";

import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { InventoryItemId } from "@/lib/inventory";
import type { MessageKey } from "@/lib/i18n/messages";

const ITEM_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
};

export type HomeReturnPopsProps = {
  loginReward: {
    streak: number;
    itemId: InventoryItemId;
    amount: number;
  } | null;
  onDismissLogin: () => void;
  claimedDividendT: number | null;
  onDismissDividend: () => void;
  rankChips: string[];
  onDismissRank: () => void;
};

export function HomeReturnPops({
  loginReward,
  onDismissLogin,
  claimedDividendT,
  onDismissDividend,
  rankChips,
  onDismissRank,
}: HomeReturnPopsProps) {
  const { t, locale } = useI18n();

  if (!loginReward && !(claimedDividendT != null && claimedDividendT > 0) && rankChips.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-[60] flex justify-center px-3">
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

        {claimedDividendT != null && claimedDividendT > 0 ? (
          <div
            role="status"
            className="border border-[color:var(--gain)] bg-[color:var(--surface-strong)] px-3 py-2.5"
          >
            <p className="text-[13px] font-semibold text-[color:var(--gain)]">
              {t("homeIdleClaimed", {
                amount: formatDurationSeconds(claimedDividendT, locale),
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
}

export default HomeReturnPops;
