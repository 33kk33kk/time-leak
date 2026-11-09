"use client";

import { useEffect, useRef, useState } from "react";

export type LifeTimerProps = {
  /** Remaining life in seconds (T). */
  remainingTimeT: number;
  /** Server flag — forces game-over when true. */
  isDead?: boolean;
  /** ISO timestamptz of last server sync; used to align the local countdown. */
  lastCalculatedAt?: string;
};

function formatRemainingMs(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1_000);
  const millis = clamped % 1_000;

  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  const mmm = String(millis).padStart(3, "0");

  return `${hh}:${mm}:${ss}.${mmm}`;
}

function initialRemainingMs(
  remainingTimeT: number,
  lastCalculatedAt?: string
): number {
  const baseMs = Math.max(0, remainingTimeT) * 1_000;
  if (!lastCalculatedAt) return baseMs;

  const calculatedAt = Date.parse(lastCalculatedAt);
  if (Number.isNaN(calculatedAt)) return baseMs;

  const elapsed = Date.now() - calculatedAt;
  return Math.max(0, baseMs - elapsed);
}

export function LifeTimer({
  remainingTimeT,
  isDead = false,
  lastCalculatedAt,
}: LifeTimerProps) {
  const [remainingMs, setRemainingMs] = useState(() =>
    initialRemainingMs(remainingTimeT, lastCalculatedAt)
  );
  const deadlineRef = useRef<number>(Date.now() + remainingMs);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const nextMs = initialRemainingMs(remainingTimeT, lastCalculatedAt);
    deadlineRef.current = Date.now() + nextMs;
    setRemainingMs(nextMs);
  }, [remainingTimeT, lastCalculatedAt]);

  useEffect(() => {
    if (isDead) {
      setRemainingMs(0);
      return;
    }

    const tick = () => {
      const left = Math.max(0, deadlineRef.current - Date.now());
      setRemainingMs(left);
      if (left > 0) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [isDead, remainingTimeT, lastCalculatedAt]);

  const showDeath = isDead || remainingMs <= 0;

  if (showDeath) {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="fixed inset-0 z-50 flex items-center justify-center bg-red-700 text-white animate-pulse"
      >
        <div className="text-center px-6">
          <p className="text-5xl sm:text-7xl font-black tracking-tight uppercase">
            TIME UP
          </p>
          <p className="mt-4 text-lg sm:text-2xl font-semibold opacity-90">
            You are dead. Data will be reset.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="font-mono tabular-nums text-4xl sm:text-6xl tracking-tight"
      aria-live="polite"
      aria-atomic="true"
    >
      {formatRemainingMs(remainingMs)}
    </div>
  );
}

export default LifeTimer;
