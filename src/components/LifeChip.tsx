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
    <motion.div
      layout
      className={`life-pulse relative flex items-center gap-2 border bg-[color:var(--chip-bg)] px-2.5 py-1.5 ${
        compact ? "" : "sm:px-3 sm:py-1.5"
      }`}
      style={{
        borderColor: accent ?? "rgba(196, 30, 58, 0.35)",
      }}
      aria-live="polite"
      aria-atomic="true"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-0.5 bg-[color:var(--accent)]"
        style={accent ? { background: accent } : undefined}
      />
      {flairId === "flair_crimson" ? (
        <span
          aria-hidden
          className="absolute inset-0 bg-[color:var(--accent)]/10"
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
          className="pointer-events-none absolute inset-0"
          style={{ boxShadow: `inset 0 0 0 2px ${accent}` }}
        />
      ) : null}

      <span className="relative text-[9px] font-semibold uppercase tracking-[0.2em] text-[color:var(--muted)]">
        {t("lifeChipLabel")}
      </span>
      <span
        className={`relative font-mono text-sm font-medium tabular-nums tracking-tight ${
          life.isDead
            ? "text-[color:var(--danger)]"
            : "text-[color:var(--accent)]"
        }`}
        style={!life.isDead && accent ? { color: accent } : undefined}
      >
        {life.isDead ? t("lifeTimeUp") : formatCountdownClock(life.displayMs)}
      </span>

      <AnimatePresence>
        {life.flash ? (
          <motion.span
            key={life.flash.id}
            initial={{ opacity: 0, y: 8, scale: 0.88 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className={`absolute -bottom-5 right-0 font-mono text-[11px] font-semibold tabular-nums ${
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
            initial={{ opacity: 0.55 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.85 }}
            className={`pointer-events-none absolute inset-0 ${
              positive
                ? "bg-[color:var(--gain)]/18"
                : "bg-[color:var(--danger)]/22"
            }`}
          />
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}
