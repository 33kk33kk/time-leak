"use client";

import { memo, useEffect, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import {
  LIFE_STARTED_EVENT,
  LifeClockText,
  useLife,
} from "@/components/LifeProvider";
import { LifeMark } from "@/components/LifeMark";
import { formatDeltaSeconds } from "@/lib/formatDuration";
import {
  getPrestigeItem,
  readEquippedFlair,
  type PrestigeItemId,
} from "@/lib/prestige";

export const LifeChip = memo(function LifeChip({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [flairId, setFlairId] = useState<PrestigeItemId | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const onStart = () => {
      setStarting(true);
      window.setTimeout(() => setStarting(false), 2800);
    };
    window.addEventListener(LIFE_STARTED_EVENT, onStart);
    return () => window.removeEventListener(LIFE_STARTED_EVENT, onStart);
  }, []);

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
      data-life-chip
      data-life-paused={life.lifePaused ? "1" : undefined}
      data-life-starting={starting ? "1" : undefined}
      className={`relative flex min-h-11 items-center gap-1.5 overflow-hidden rounded-full bg-[color:var(--chip-bg)] px-3 py-1.5 shadow-[var(--elev-1)] ${
        compact ? "" : "sm:px-3.5 sm:py-1.5"
      } ${starting ? "life-chip-ignite" : ""}`}
      style={
        accent
          ? { boxShadow: `inset 0 0 0 1px ${accent}` }
          : undefined
      }
      aria-live="polite"
      aria-atomic="true"
      aria-label={
        starting
          ? t("lifeChipDrainStart")
          : life.lifePaused
            ? t("tutPaused")
            : undefined
      }
    >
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

      <span
        className={`relative ${
          life.isDead ? "text-[color:var(--danger)]" : "text-[color:var(--accent)]"
        }`}
        style={!life.isDead && accent ? { color: accent } : undefined}
      >
        <LifeMark size={16} />
      </span>
      <span className="relative text-[11px] font-semibold text-[color:var(--ink)]/75">
        {t("lifeChipLabel")}
      </span>
      {life.isDead ? (
        <span className="relative font-mono text-[15px] font-semibold tabular-nums tracking-tight text-[color:var(--danger)]">
          {t("lifeChipEmpty")}
        </span>
      ) : (
        <LifeClockText
          className="relative font-mono text-[15px] font-semibold tabular-nums tracking-tight text-[color:var(--accent)]"
          style={accent ? { color: accent } : undefined}
          enabled={life.ready}
        />
      )}

      {life.flash ? (
        <span
          key={life.flash.id}
          className={`absolute -bottom-5 right-0 font-mono text-[11px] font-semibold tabular-nums ${
            positive
              ? "text-[color:var(--gain)]"
              : negative
                ? "text-[color:var(--danger)]"
                : "text-[color:var(--muted)]"
          }`}
        >
          {formatDeltaSeconds(life.flash.deltaT, locale)}
        </span>
      ) : null}
    </div>
  );
});
