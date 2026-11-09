"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";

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

/** Phone-width foremost confirm for burning life (trade / prestige). */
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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[90] flex justify-center bg-[color:var(--ink)]/45"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="relative flex h-full w-full max-w-[24rem] flex-col bg-[color:var(--bg-0)] shadow-[0_0_40px_rgba(26,21,17,0.35)] sm:max-w-sm">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(180,20,42,0.22),transparent_55%)]"
        />
        <div className="relative flex flex-1 flex-col justify-center px-5 py-8">
          <p
            id="spend-confirm-title"
            className="font-display text-3xl tracking-[0.04em] text-[color:var(--ink)]"
          >
            {title}
          </p>
          <p className="mt-5 text-base font-semibold text-[color:var(--ink)]">
            {headline}
          </p>
          <p className="mt-2 text-sm text-[color:var(--muted)]">{detail}</p>
          <p className="mt-4 font-mono text-sm tabular-nums text-[color:var(--danger)]">
            {costLabel}
          </p>
          <div className="mt-6 border border-[color:var(--accent)]/35 bg-[color:var(--accent)]/8 px-4 py-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--muted)]">
              {t("investConfirmRemainingAfter")}
            </p>
            <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight text-[color:var(--accent)]">
              {remainingAfterLabel}
            </p>
          </div>
          <div className="mt-8 grid grid-cols-1 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="min-h-14 border border-[color:var(--accent)] bg-[color:var(--accent)] px-5 py-4 text-base font-semibold text-[color:var(--death-ink)] disabled:opacity-50"
            >
              {busy ? "…" : confirmLabel}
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
      </div>
    </motion.div>
  );
}

export default SpendLifeConfirmModal;
