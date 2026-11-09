"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import {
  formatCountdownClock,
  formatDeltaSeconds,
} from "@/lib/formatDuration";
import {
  getPrestigeItem,
  readEquippedFlair,
  type PrestigeItemId,
} from "@/lib/prestige";

export function LifeChip({ compact = false }: { compact?: boolean }) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [flairId, setFlairId] = useState<PrestigeItemId | null>(null);

  useEffect(() => {
    setFlairId(readEquippedFlair());
    const sync = () => setFlairId(readEquippedFlair());
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("storage", sync);
    };
  }, [life.flash]);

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
  const flair = flairId ? getPrestigeItem(flairId) : null;
  const accent = flair?.accent;

  return (
    <div
      className={`relative flex items-center gap-2 border bg-[color:var(--chip-bg)] px-2.5 py-1.5 ${
        compact ? "" : "sm:px-3 sm:py-1.5"
      }`}
      style={{
        borderColor: accent ?? "var(--line)",
        boxShadow: accent ? `inset 0 0 0 1px ${accent}55` : undefined,
      }}
      aria-live="polite"
      aria-atomic="true"
    >
      {flairId === "flair_crimson" ? (
        <span
          aria-hidden
          className="absolute inset-0 bg-[color:var(--accent)]/12"
        />
      ) : null}
      {flairId === "flair_gilt" ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
          style={{ background: accent }}
        />
      ) : null}
      {flairId === "flair_void" ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[1px]"
          style={{ boxShadow: `inset 0 0 0 2px ${accent}` }}
        />
      ) : null}

      <span className="relative text-[10px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
        {t("lifeChipLabel")}
      </span>
      <span
        className={`relative font-mono text-sm tabular-nums tracking-tight ${
          life.isDead
            ? "text-[color:var(--danger)]"
            : "text-[color:var(--accent)]"
        }`}
        style={
          !life.isDead && accent ? { color: accent } : undefined
        }
      >
        {life.isDead ? t("lifeTimeUp") : formatCountdownClock(life.displayMs)}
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
