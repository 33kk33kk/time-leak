"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";

export type TradeConfirmModalProps = {
  side: "buy" | "sell";
  amount: number;
  assetLabel: string;
  priceLabel: string;
  deltaLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Full-screen / foremost buy-sell confirmation. */
export function TradeConfirmModal({
  side,
  amount,
  assetLabel,
  priceLabel,
  deltaLabel,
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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[90] flex flex-col bg-[color:var(--bg-0)]"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(180,20,42,0.22),transparent_55%)]"
      />

      <div className="relative flex flex-1 flex-col justify-center px-5 py-8">
        <p
          id="trade-confirm-title"
          className="font-display text-4xl tracking-[0.04em] text-[color:var(--ink)]"
        >
          {t("investConfirmTitle")}
        </p>
        <p className="mt-6 text-lg font-semibold text-[color:var(--ink)]">
          {side === "buy" ? t("investConfirmBuy") : t("investConfirmSell")}
        </p>
        <p className="mt-3 font-mono text-base tabular-nums text-[color:var(--accent)]">
          {t("investConfirmBody", {
            side: side === "buy" ? t("investQuickBuy") : t("investQuickSell"),
            amount,
            asset: assetLabel,
          })}
        </p>
        <p className="mt-2 font-mono text-sm text-[color:var(--muted)]">
          {amount} × {priceLabel}
        </p>
        <p className="mt-6 font-mono text-xl tabular-nums text-[color:var(--ink)]">
          {t("investConfirmDelta", { delta: deltaLabel })}
        </p>

        <div className="mt-10 grid grid-cols-1 gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="min-h-14 border border-[color:var(--accent)] bg-[color:var(--accent)] px-5 py-4 text-base font-semibold text-[color:var(--death-ink)] disabled:opacity-50"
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
            className="min-h-12 px-5 py-3 text-sm font-semibold text-[color:var(--muted)]"
          >
            {t("investCancel")}
          </button>
        </div>
      </div>
    </motion.div>
  );
}

export default TradeConfirmModal;
