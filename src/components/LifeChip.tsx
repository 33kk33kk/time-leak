"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import {
  formatDeltaSeconds,
  formatDurationMs,
} from "@/lib/formatDuration";

export function LifeChip({ compact = false }: { compact?: boolean }) {
  const { t, locale } = useI18n();
  const life = useLife();

  if (!life.ready) {
    return (
      <span className="font-mono text-[11px] tracking-wide text-[color:var(--muted)]">
        {t("lifeSyncing")}
      </span>
    );
  }

  if (life.error && life.remainingMs <= 0 && !life.isDead) {
    return (
      <span className="text-[11px] text-[color:var(--danger)]" role="alert">
        {t("lifeSyncError")}
      </span>
    );
  }

  const positive = (life.flash?.deltaT ?? 0) > 0;
  const negative = (life.flash?.deltaT ?? 0) < 0;
  // Show millis only in the tense last minute.
  const withMillis = life.displayMs > 0 && life.displayMs < 60_000;

  return (
    <div
      className={`relative flex items-center gap-2 border border-[color:var(--line)] bg-[color:var(--chip-bg)] px-2.5 py-1.5 ${
        compact ? "" : "sm:px-3 sm:py-1.5"
      }`}
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
        {t("lifeChipLabel")}
      </span>
      <span
        className={`font-mono text-sm tabular-nums tracking-tight ${
          life.isDead
            ? "text-[color:var(--danger)]"
            : "text-[color:var(--accent)]"
        }`}
      >
        {life.isDead
          ? t("lifeTimeUp")
          : formatDurationMs(life.displayMs, locale, { withMillis })}
      </span>

      <AnimatePresence>
        {life.flash ? (
          <motion.span
            key={life.flash.id}
            initial={{ opacity: 0, y: 6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35 }}
            className={`absolute -bottom-5 right-0 font-mono text-[11px] tabular-nums ${
              positive
                ? "text-[color:var(--gain)]"
                : negative
                  ? "text-[color:var(--danger)]"
                  : "text-[color:var(--muted)]"
            }`}
          >
            {formatDeltaSeconds(life.flash.deltaT, locale)}
          </motion.span>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {life.flash ? (
          <motion.span
            key={`flash-ring-${life.flash.id}`}
            initial={{ opacity: 0.7 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9 }}
            className={`pointer-events-none absolute inset-0 ${
              positive
                ? "bg-[color:var(--gain)]/20"
                : "bg-[color:var(--danger)]/25"
            }`}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
