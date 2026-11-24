"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { modalPanel, modalScrim, springSoft } from "@/lib/motion";
import { haptic } from "@/lib/haptics";

export type TradeConfirmModalProps = {
  side: "buy" | "sell";
  amount: number;
  assetLabel: string;
  priceLabel: string;
  deltaLabel: string;
  taxLabel?: string | null;
  remainingAfterLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Foremost buy/sell confirmation — phone-width panel. */
export function TradeConfirmModal({
  side,
  amount,
  assetLabel,
  priceLabel,
  deltaLabel,
  taxLabel = null,
  remainingAfterLabel,
  busy = false,
  onConfirm,
  onCancel,
}: TradeConfirmModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [busy, onCancel]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trade-confirm-title"
      {...modalScrim}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 px-5 backdrop-blur-[1px]"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <motion.div
        {...modalPanel}
        transition={springSoft}
        className="tl-modal relative w-full max-w-[320px] px-5 py-5"
      >
        <p className="eyebrow text-[color:var(--accent)]">
          {t("investConfirmTitle")}
        </p>
        <p
          id="trade-confirm-title"
          className="mt-1.5 font-display text-2xl tracking-[0.04em] text-[color:var(--ink)]"
        >
          {side === "buy" ? t("investConfirmBuy") : t("investConfirmSell")}
        </p>
        <p className="mt-3 font-mono text-[12px] tabular-nums text-[color:var(--accent)]">
          {t("investConfirmBody", {
            side: side === "buy" ? t("investQuickBuy") : t("investQuickSell"),
            amount,
            asset: assetLabel,
          })}
        </p>
        <p className="mt-1 font-mono text-[11px] text-[color:var(--muted)]">
          {amount} × {priceLabel}
        </p>
        <p className="mt-2 font-mono text-[12px] tabular-nums text-[color:var(--muted)]">
          {t("investConfirmDelta", { delta: deltaLabel })}
        </p>
        {taxLabel ? (
          <p className="mt-1 font-mono text-[12px] tabular-nums text-[color:var(--danger)]">
            {taxLabel}
          </p>
        ) : null}

        <div className="tl-card mt-3 bg-[color:var(--accent)]/10 px-3 py-2.5">
          <p className="text-[11px] font-semibold text-[color:var(--ink)]/75">
            {t("investConfirmRemainingAfter")}
          </p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums tracking-tight text-[color:var(--accent)]">
            {remainingAfterLabel}
          </p>
        </div>

        <div className="mt-5 flex flex-col gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              haptic(14);
              onConfirm();
            }}
            className="btn-primary min-h-14 text-[16px] font-bold"
          >
            {busy
              ? "…"
              : side === "buy"
                ? t("investConfirmBuy")
                : t("investConfirmSell")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="btn-steel min-h-12 text-[15px] font-semibold"
          >
            {t("investCancel")}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default TradeConfirmModal;
