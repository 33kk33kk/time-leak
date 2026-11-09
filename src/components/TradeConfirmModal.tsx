"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { modalPanel, modalScrim, springSoft } from "@/lib/motion";

export type TradeConfirmModalProps = {
  side: "buy" | "sell";
  amount: number;
  assetLabel: string;
  priceLabel: string;
  deltaLabel: string;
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
      className="fixed inset-0 z-[90] flex justify-center bg-[color:var(--ink)]/55 backdrop-blur-[2px]"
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
        className="relative flex h-full w-full max-w-[24rem] flex-col bg-[color:var(--bone)] sm:max-w-sm"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_-10%,rgba(196,30,58,0.22),transparent_55%)]"
        />
        <div aria-hidden className="pointer-events-none absolute inset-0 scanline opacity-50" />

        <div className="relative flex flex-1 flex-col justify-center px-5 py-8">
          <p className="eyebrow">{t("investConfirmTitle")}</p>
          <p
            id="trade-confirm-title"
            className="mt-2 font-display text-4xl tracking-[0.04em] text-[color:var(--ink)]"
          >
            {side === "buy" ? t("investConfirmBuy") : t("investConfirmSell")}
          </p>
          <p className="mt-4 font-mono text-sm tabular-nums text-[color:var(--accent)]">
            {t("investConfirmBody", {
              side: side === "buy" ? t("investQuickBuy") : t("investQuickSell"),
              amount,
              asset: assetLabel,
            })}
          </p>
          <p className="mt-1 font-mono text-xs text-[color:var(--muted)]">
            {amount} × {priceLabel}
          </p>
          <p className="mt-4 font-mono text-sm tabular-nums text-[color:var(--muted)]">
            {t("investConfirmDelta", { delta: deltaLabel })}
          </p>

          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.12 }}
            className="mt-7 border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/8 px-4 py-4"
          >
            <p className="eyebrow">{t("investConfirmRemainingAfter")}</p>
            <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight text-[color:var(--accent)]">
              {remainingAfterLabel}
            </p>
          </motion.div>

          <div className="mt-8 grid grid-cols-1 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="btn-primary min-h-14 text-base"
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
              className="btn-ghost"
            >
              {t("investCancel")}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default TradeConfirmModal;
