"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { modalPanel, modalScrim, springSoft } from "@/lib/motion";
import { haptic } from "@/lib/haptics";

export type SpendLifeConfirmModalProps = {
  title: string;
  headline: string;
  detail: string;
  costLabel: string;
  remainingAfterLabel: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Phone-width foremost confirm for burning life (prestige). */
export function SpendLifeConfirmModal({
  title,
  headline,
  detail,
  costLabel,
  remainingAfterLabel,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
}: SpendLifeConfirmModalProps) {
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
      aria-labelledby="spend-confirm-title"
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
        <div className="relative">
          <p id="spend-confirm-title" className="eyebrow">
            {title}
          </p>
          <p className="mt-2 font-display text-3xl tracking-[0.04em] text-[color:var(--ink)]">
            {headline}
          </p>
          <p className="mt-4 font-prestige text-sm leading-relaxed text-[color:var(--muted)]">
            {detail}
          </p>
          <p className="mt-4 font-mono text-sm tabular-nums text-[color:var(--danger)]">
            {costLabel}
          </p>
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.12 }}
            className="tl-card mt-4 bg-[color:var(--accent)]/10 px-4 py-4"
          >
            <p className="eyebrow">{t("investConfirmRemainingAfter")}</p>
            <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight text-[color:var(--accent)]">
              {remainingAfterLabel}
            </p>
          </motion.div>
          <div className="mt-5 flex flex-col gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptic(14);
                onConfirm();
              }}
              className="btn-primary min-h-14 text-[16px]"
            >
              {busy ? "…" : confirmLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="btn-steel min-h-12 text-[15px]"
            >
              {t("investCancel")}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default SpendLifeConfirmModal;
