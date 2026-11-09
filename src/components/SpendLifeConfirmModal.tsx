"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { modalPanel, modalScrim, springSoft } from "@/lib/motion";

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
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_-10%,rgba(196,30,58,0.26),transparent_55%)]"
        />
        <div className="relative flex flex-1 flex-col justify-center px-5 py-8">
          <p id="spend-confirm-title" className="eyebrow">
            {title}
          </p>
          <p className="mt-2 font-display text-4xl tracking-[0.04em] text-[color:var(--ink)]">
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
              {busy ? "…" : confirmLabel}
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

export default SpendLifeConfirmModal;
