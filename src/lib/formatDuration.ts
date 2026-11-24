/**
 * Human-readable life / cost formatting.
 * Never show bare "T" — scale into seconds / minutes / hours / days.
 */

import type { Locale } from "@/lib/i18n/messages";

export type DurationParts = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  millis: number;
  totalSeconds: number;
  sign: 1 | -1 | 0;
};

export function splitDurationMs(ms: number): DurationParts {
  const sign: 1 | -1 | 0 = ms > 0 ? 1 : ms < 0 ? -1 : 0;
  const abs = Math.abs(ms);
  const days = Math.floor(abs / 86_400_000);
  const hours = Math.floor((abs % 86_400_000) / 3_600_000);
  const minutes = Math.floor((abs % 3_600_000) / 60_000);
  const seconds = Math.floor((abs % 60_000) / 1_000);
  const millis = Math.floor(abs % 1_000);
  return {
    days,
    hours,
    minutes,
    seconds,
    millis,
    totalSeconds: abs / 1_000,
    sign,
  };
}

function joinJa(parts: string[]): string {
  return parts.join("");
}

function joinEn(parts: string[]): string {
  return parts.join(" ");
}

/**
 * Auto-scale a duration in milliseconds for display.
 * Examples (JA): 90_000 → 1分30秒 · 3_600_000 → 1時間 · 90_000_000 → 1日1時間
 * Examples (EN): 90_000 → 1m 30s · 3_600_000 → 1h · 90_000_000 → 1d 1h
 */
export function formatDurationMs(
  ms: number,
  locale: Locale,
  opts?: { withMillis?: boolean; signed?: boolean }
): string {
  const withMillis = opts?.withMillis ?? false;
  const signed = opts?.signed ?? false;
  const parts = splitDurationMs(ms);
  const prefix =
    signed && parts.sign > 0 ? "+" : signed && parts.sign < 0 ? "−" : "";

  if (parts.totalSeconds === 0) {
    if (withMillis) {
      return locale === "ja" ? `${prefix}0.000秒` : `${prefix}0.000s`;
    }
    return locale === "ja" ? `${prefix}0秒` : `${prefix}0s`;
  }

  const chunks: string[] = [];

  if (parts.days > 0) {
    chunks.push(locale === "ja" ? `${parts.days}日` : `${parts.days}d`);
    if (parts.hours > 0) {
      chunks.push(locale === "ja" ? `${parts.hours}時間` : `${parts.hours}h`);
    }
    // Days scale: stop at hours for readability.
    return prefix + (locale === "ja" ? joinJa(chunks) : joinEn(chunks));
  }

  if (parts.hours > 0) {
    chunks.push(locale === "ja" ? `${parts.hours}時間` : `${parts.hours}h`);
    if (parts.minutes > 0) {
      chunks.push(locale === "ja" ? `${parts.minutes}分` : `${parts.minutes}m`);
    }
    // Hours scale: include minutes when non-zero; drop seconds.
    return prefix + (locale === "ja" ? joinJa(chunks) : joinEn(chunks));
  }

  if (parts.minutes > 0) {
    chunks.push(locale === "ja" ? `${parts.minutes}分` : `${parts.minutes}m`);
    if (parts.seconds > 0 || withMillis) {
      if (withMillis) {
        const sec = `${parts.seconds}.${String(parts.millis).padStart(3, "0")}`;
        chunks.push(locale === "ja" ? `${sec}秒` : `${sec}s`);
      } else {
        chunks.push(
          locale === "ja" ? `${parts.seconds}秒` : `${parts.seconds}s`
        );
      }
    }
    return prefix + (locale === "ja" ? joinJa(chunks) : joinEn(chunks));
  }

  // Under one minute — show seconds (optionally with millis).
  if (withMillis) {
    const sec = `${parts.seconds}.${String(parts.millis).padStart(3, "0")}`;
    return prefix + (locale === "ja" ? `${sec}秒` : `${sec}s`);
  }
  return (
    prefix +
    (locale === "ja" ? `${parts.seconds}秒` : `${parts.seconds}s`)
  );
}

/** Format whole-second life / cost / stake amounts. */
export function formatDurationSeconds(
  seconds: number,
  locale: Locale,
  opts?: { signed?: boolean }
): string {
  const ms = Math.trunc(seconds) * 1_000;
  return formatDurationMs(ms, locale, { withMillis: false, signed: opts?.signed });
}

/** Signed delta helper for flashes / trade results. */
export function formatDeltaSeconds(deltaT: number, locale: Locale): string {
  return formatDurationSeconds(deltaT, locale, { signed: true });
}

/** Real hours / minutes / seconds (floor of remaining ms). No decimals. */
export function formatCountdownHms(ms: number): string {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    const hh = String(hours).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * Remaining-life countdown. Hours / minutes / seconds are real (floor of ms).
 * The two decimals are cosmetic — pass `frac` (HUD uses random digits).
 * Never derived from remaining milliseconds.
 */
export function formatCountdownClock(ms: number, frac = "00"): string {
  const cc = frac.padStart(2, "0").slice(-2);
  return `${formatCountdownHms(ms)}.${cc}`;
}

/** Signed PnL rate as percent string, e.g. +12.4% / −3.1%. */
export function formatPnlRate(rate: number): string {
  if (!Number.isFinite(rate)) return "—";
  const pct = rate * 100;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  return `${sign}${Math.abs(pct).toFixed(1)}%`;
}
