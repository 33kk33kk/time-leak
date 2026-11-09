/**
 * Pure life-drain calculation for TIME LEAK.
 * Mirrors the Postgres function `apply_life_drain()` (identity via auth.uid()).
 * Unit-testable: pass profile fields + `now`; no I/O, no secrets.
 */

export type LifeProfileInput = {
  /** Remaining life in whole seconds (T). */
  remainingTimeT: number;
  /** ISO timestamptz (or Date) of last drain application. Null = never drained. */
  lastCalculatedAt: string | Date | null;
  /** Already dead — drain is a no-op except echoing state. */
  isDead: boolean;
};

export type LifeProfileOutput = {
  remainingTimeT: number;
  lastCalculatedAt: string; // ISO timestamptz
  isDead: boolean;
  /** Whole seconds subtracted this call (0 if skipped / first stamp). */
  drainedSeconds: number;
};

function toDate(value: string | Date | null | undefined): Date | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIso(now: Date): string {
  return now.toISOString();
}

/**
 * Apply elapsed wall-clock time since `lastCalculatedAt` as a drain on
 * `remainingTimeT`. Clamps remaining to 0 and sets `isDead` when depleted.
 *
 * Rules:
 * - If already dead: return remaining 0, isDead true, stamp `now` (idempotent).
 * - If `lastCalculatedAt` is null: stamp `now` without draining (first access).
 * - Else: drain floor((now - lastCalculatedAt) / 1000) seconds (never negative).
 */
export function applyLifeDrain(
  profile: LifeProfileInput,
  now: Date = new Date()
): LifeProfileOutput {
  const nowIso = toIso(now);

  if (profile.isDead) {
    return {
      remainingTimeT: 0,
      lastCalculatedAt: nowIso,
      isDead: true,
      drainedSeconds: 0,
    };
  }

  const last = toDate(profile.lastCalculatedAt);
  const current = Math.max(0, Math.floor(profile.remainingTimeT));

  if (last == null) {
    return {
      remainingTimeT: current,
      lastCalculatedAt: nowIso,
      isDead: false,
      drainedSeconds: 0,
    };
  }

  const elapsedMs = Math.max(0, now.getTime() - last.getTime());
  const drainedSeconds = Math.floor(elapsedMs / 1000);
  const nextRemaining = Math.max(0, current - drainedSeconds);
  const isDead = nextRemaining <= 0;

  return {
    remainingTimeT: isDead ? 0 : nextRemaining,
    lastCalculatedAt: nowIso,
    isDead,
    drainedSeconds,
  };
}

export default applyLifeDrain;
