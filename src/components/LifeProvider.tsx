"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { formatCountdownClock } from "@/lib/formatDuration";
import {
  INITIAL_LIFE_SECONDS,
  clearDeadline,
  clearHoldings,
  deadlineFromRemaining,
  defaultHoldings,
  formatLifeMs,
  readDeadline,
  readHoldings,
  remainingFromDeadline,
  wasBootstrapped,
  writeDeadline,
  writeHoldings,
  type PersistedHoldings,
} from "@/lib/lifePersistence";
import {
  clearAllPlayerStats,
  ensureStartedAt,
} from "@/lib/playerStats";
import { clearPrestige } from "@/lib/prestige";
import { isTimePactActive } from "@/lib/inventory";
import { shouldShowTutorial } from "@/lib/firstTutorial";

/** Fired when wall-clock drain begins after first-run tutorial skip/complete. */
export const LIFE_STARTED_EVENT = "time-leak:life-started";

export type LifeFlash = {
  id: number;
  deltaT: number;
} | null;

type LifeContextValue = {
  ready: boolean;
  error: string | null;
  mode: "mock" | "live" | null;
  deadlineEpochMs: number;
  /** Floor seconds from durable deadline — updates ~1Hz, not every frame. */
  remainingMs: number;
  remainingTimeT: number;
  isDead: boolean;
  holdings: PersistedHoldings;
  flash: LifeFlash;
  /** Apply an instantaneous life delta (seconds). Updates deadline + storage. */
  adjustLifeSeconds: (deltaT: number) => void;
  /** Replace remaining from authoritative server sync. */
  syncFromServer: (args: {
    remainingTimeT: number;
    lastCalculatedAt?: string;
    isDead?: boolean;
    mode?: "mock" | "live";
  }) => void;
  setHoldings: (holdings: PersistedHoldings) => void;
  /** Death reset — fresh 24h mock life. */
  resetAfterDeath: () => void;
  /** Mock revive pack — keep progress, restore life seconds. */
  reviveFromDeath: (seconds: number) => void;
  /**
   * Soft display ms — same as remainingMs for non-chip consumers.
   * HUD uses `useLifeDisplayMs()` / `LifeClockText` for centiseconds.
   */
  displayMs: number;
  /** Tutorial (and similar) freeze wall-clock drain without changing remaining. */
  lifePaused: boolean;
  pauseLife: () => void;
  resumeLife: () => void;
};

const LifeContext = createContext<LifeContextValue | null>(null);

const LIFE_PAUSE_KEY = "time-leak.lifePause.v1";

function readStoredPauseAt(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LIFE_PAUSE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as { at?: number };
    return typeof o.at === "number" && o.at > 0 ? o.at : null;
  } catch {
    return null;
  }
}

function writeStoredPauseAt(at: number | null): void {
  if (typeof window === "undefined") return;
  try {
    if (at == null) window.localStorage.removeItem(LIFE_PAUSE_KEY);
    else window.localStorage.setItem(LIFE_PAUSE_KEY, JSON.stringify({ at }));
  } catch {
    /* */
  }
}

/** Shared freeze instant — display clock reads this without React. */
let pauseAtMs: number | null = null;

function clockNow(): number {
  return pauseAtMs ?? Date.now();
}

/** Freeze remaining as soon as a first-run tutorial is pending — before splash/HUD. */
function holdIfTutorial(): void {
  if (typeof window === "undefined") return;
  if (!shouldShowTutorial()) return;
  if (pauseAtMs != null) return;
  pauseAtMs = Date.now();
  writeStoredPauseAt(pauseAtMs);
}

/** Shared deadline for chip-local ticking without Provider setState. */
const deadlineStore = {
  epochMs: Date.now() + INITIAL_LIFE_SECONDS * 1_000,
  listeners: new Set<() => void>(),
  set(next: number) {
    this.epochMs = next;
    this.listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  },
};

export type LifeProviderProps = {
  accessToken?: string;
  children: ReactNode;
};

export function LifeProvider({ accessToken, children }: LifeProviderProps) {
  holdIfTutorial();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"mock" | "live" | null>(null);
  const [deadlineEpochMs, setDeadlineEpochMs] = useState(() =>
    Date.now() + INITIAL_LIFE_SECONDS * 1_000
  );
  const [holdings, setHoldingsState] = useState<PersistedHoldings>(defaultHoldings);
  const [flash, setFlash] = useState<LifeFlash>(null);
  /** Coarse remaining for tree consumers — 1Hz, not rAF. */
  const [coarseMs, setCoarseMs] = useState(INITIAL_LIFE_SECONDS * 1_000);
  const [lifePaused, setLifePaused] = useState(false);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineRef = useRef(deadlineEpochMs);
  deadlineRef.current = deadlineEpochMs;

  const applyDeadline = useCallback((next: number, persist = true) => {
    setDeadlineEpochMs(next);
    deadlineRef.current = next;
    deadlineStore.set(next);
    if (persist) writeDeadline(next);
    const snap = remainingFromDeadline(next);
    setCoarseMs(snap.remainingMs);
  }, []);

  const setHoldings = useCallback((next: PersistedHoldings) => {
    setHoldingsState(next);
    writeHoldings(next);
  }, []);

  const adjustLifeSeconds = useCallback(
    (deltaT: number) => {
      if (!Number.isFinite(deltaT) || deltaT === 0) return;
      const next = deadlineRef.current + deltaT * 1_000;
      applyDeadline(next, true);
      setFlash({ id: Date.now(), deltaT });
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlash(null), 1_400);
    },
    [applyDeadline]
  );

  const syncFromServer = useCallback(
    (args: {
      remainingTimeT: number;
      lastCalculatedAt?: string;
      isDead?: boolean;
      mode?: "mock" | "live";
    }) => {
      if (args.mode) setMode(args.mode);
      if (args.isDead) {
        applyDeadline(Date.now(), true);
        return;
      }
      const next = deadlineFromRemaining(
        args.remainingTimeT,
        Date.now(),
        args.lastCalculatedAt
      );
      applyDeadline(next, true);
    },
    [applyDeadline]
  );

  const pauseLife = useCallback(() => {
    if (pauseAtMs != null) {
      setLifePaused(true);
      return;
    }
    pauseAtMs = Date.now();
    writeStoredPauseAt(pauseAtMs);
    setLifePaused(true);
    lastDisplayBucket = -1;
    emitDisplayMs();
    const left = Math.max(0, deadlineRef.current - pauseAtMs);
    setCoarseMs(left);
  }, []);

  const resumeLife = useCallback(() => {
    if (pauseAtMs == null) {
      setLifePaused(false);
      return;
    }
    const held = Date.now() - pauseAtMs;
    pauseAtMs = null;
    writeStoredPauseAt(null);
    setLifePaused(false);
    applyDeadline(deadlineRef.current + Math.max(0, held), true);
    lastDisplayBucket = -1;
    emitDisplayMs();
    try {
      window.dispatchEvent(new Event(LIFE_STARTED_EVENT));
    } catch {
      /* */
    }
  }, [applyDeadline]);

  const resetAfterDeath = useCallback(() => {
    pauseAtMs = null;
    writeStoredPauseAt(null);
    setLifePaused(false);
    clearDeadline();
    clearHoldings();
    clearAllPlayerStats();
    clearPrestige();
    const now = Date.now();
    ensureStartedAt(now);
    const fresh = now + INITIAL_LIFE_SECONDS * 1_000;
    const holdingsFresh = defaultHoldings();
    applyDeadline(fresh, true);
    setHoldings(holdingsFresh);
    setError(null);
    setMode("mock");
  }, [applyDeadline, setHoldings]);

  const reviveFromDeath = useCallback(
    (seconds: number) => {
      const add = Math.max(60, Math.floor(seconds));
      pauseAtMs = null;
      writeStoredPauseAt(null);
      setLifePaused(false);
      applyDeadline(Date.now() + add * 1_000, true);
      setError(null);
    },
    [applyDeadline]
  );

  useEffect(() => {
    holdIfTutorial();
    if (pauseAtMs != null) {
      setLifePaused(true);
      lastDisplayBucket = -1;
      emitDisplayMs();
      return;
    }
    const stored = readStoredPauseAt();
    if (stored != null && shouldShowTutorial()) {
      pauseAtMs = stored;
      setLifePaused(true);
      lastDisplayBucket = -1;
      emitDisplayMs();
    } else if (stored != null) {
      writeStoredPauseAt(null);
    }
  }, []);

  // Hydrate from localStorage first; only bootstrap 24h on first visit.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      ensureStartedAt(Date.now());
      const storedDeadline = readDeadline();
      const storedHoldings = readHoldings();
      setHoldingsState(storedHoldings);

      if (storedDeadline != null && wasBootstrapped()) {
        applyDeadline(storedDeadline, false);
        setMode("mock");
        setReady(true);

        try {
          const headers: HeadersInit = {};
          if (accessToken) {
            headers.Authorization = `Bearer ${accessToken}`;
          }
          const res = await fetch("/api/life/sync", {
            method: "POST",
            headers,
            cache: "no-store",
          });
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as {
            remainingTimeT: number;
            isDead: boolean;
            lastCalculatedAt: string;
            mode?: "mock" | "live";
          };
          if (accessToken && data && !("error" in data) && pauseAtMs == null) {
            syncFromServer({
              remainingTimeT: data.remainingTimeT,
              lastCalculatedAt: data.lastCalculatedAt,
              isDead: data.isDead,
              mode: "live",
            });
          }
        } catch {
          /* keep local */
        }
        return;
      }

      try {
        const headers: HeadersInit = {};
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
        const res = await fetch("/api/life/sync", {
          method: "POST",
          headers,
          cache: "no-store",
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          if (!cancelled) {
            if (res.status === 401 || !accessToken) {
              const fresh = Date.now() + INITIAL_LIFE_SECONDS * 1_000;
              applyDeadline(fresh, true);
              setMode("mock");
              setReady(true);
              return;
            }
            setError(body?.error ?? `sync failed (${res.status})`);
            setReady(true);
          }
          return;
        }
        const data = (await res.json()) as {
          remainingTimeT: number;
          isDead: boolean;
          lastCalculatedAt: string;
        };
        if (cancelled) return;
        const next = deadlineFromRemaining(
          data.remainingTimeT,
          Date.now(),
          data.lastCalculatedAt
        );
        applyDeadline(next, true);
        setMode(accessToken ? "live" : "mock");
        setReady(true);
      } catch {
        if (cancelled) return;
        const fresh = Date.now() + INITIAL_LIFE_SECONDS * 1_000;
        applyDeadline(fresh, true);
        setMode("mock");
        setError(null);
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accessToken, applyDeadline, syncFromServer]);

  // Coarse 1Hz tick for tree consumers (Invest cash, Snatch lobby, map).
  // HUD uses useLifeDisplayMs() / LifeClockText for centiseconds.
  useEffect(() => {
    const sync = () => {
      if (pauseAtMs != null) {
        const left = Math.max(0, deadlineRef.current - pauseAtMs);
        setCoarseMs((prev) =>
          Math.floor(prev / 1000) === Math.floor(left / 1000) ? prev : left
        );
        return;
      }
      // 時を削る契約: pull deadline forward 1s/real-s → life drains at 2×.
      if (isTimePactActive() && deadlineRef.current > Date.now()) {
        applyDeadline(deadlineRef.current - 1_000, true);
      }
      const left = Math.max(0, deadlineRef.current - Date.now());
      setCoarseMs((prev) => {
        // Skip React update when whole-second bucket unchanged.
        if (Math.floor(prev / 1000) === Math.floor(left / 1000) && (prev > 0) === (left > 0)) {
          return prev;
        }
        return left;
      });
    };
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, [deadlineEpochMs, applyDeadline]);

  const isDead = coarseMs <= 0;

  const value = useMemo<LifeContextValue>(
    () => ({
      ready,
      error,
      mode,
      deadlineEpochMs,
      remainingMs: coarseMs,
      remainingTimeT: coarseMs / 1_000,
      isDead,
      holdings,
      flash,
      adjustLifeSeconds,
      syncFromServer,
      setHoldings,
      resetAfterDeath,
      reviveFromDeath,
      displayMs: coarseMs,
      lifePaused,
      pauseLife,
      resumeLife,
    }),
    [
      ready,
      error,
      mode,
      deadlineEpochMs,
      coarseMs,
      isDead,
      holdings,
      flash,
      adjustLifeSeconds,
      syncFromServer,
      setHoldings,
      resetAfterDeath,
      reviveFromDeath,
      lifePaused,
      pauseLife,
      resumeLife,
    ]
  );

  return <LifeContext.Provider value={value}>{children}</LifeContext.Provider>;
}

export function useLife(): LifeContextValue {
  const ctx = useContext(LifeContext);
  if (!ctx) throw new Error("useLife must be used within LifeProvider");
  return ctx;
}

export function useLifeOptional(): LifeContextValue | null {
  return useContext(LifeContext);
}

/**
 * Shared centisecond HUD clock. One 100Hz interval for chip + Home remaining
 * only — map / Invest / Territory stay on 1Hz coarseMs.
 */
const DISPLAY_BUCKET_MS = 10;
const displayListeners = new Set<(ms: number) => void>();
let displayTimer: number | null = null;
let lastDisplayBucket = -1;

function emitDisplayMs(): void {
  const left = Math.max(0, deadlineStore.epochMs - clockNow());
  const bucket = Math.floor(left / DISPLAY_BUCKET_MS);
  if (bucket === lastDisplayBucket) return;
  lastDisplayBucket = bucket;
  displayListeners.forEach((fn) => fn(left));
}

function subscribeDisplayMs(listener: (ms: number) => void): () => void {
  displayListeners.add(listener);
  listener(Math.max(0, deadlineStore.epochMs - clockNow()));
  if (displayTimer == null) {
    lastDisplayBucket = -1;
    emitDisplayMs();
    displayTimer = window.setInterval(emitDisplayMs, DISPLAY_BUCKET_MS);
  }
  return () => {
    displayListeners.delete(listener);
    if (displayListeners.size === 0 && displayTimer != null) {
      window.clearInterval(displayTimer);
      displayTimer = null;
    }
  };
}

export function useLifeDisplayMs(enabled = true): number {
  const life = useLife();
  const [ms, setMs] = useState(() =>
    Math.max(0, deadlineStore.epochMs - clockNow())
  );

  useEffect(() => {
    if (!enabled || !life.ready) return;
    lastDisplayBucket = -1;
    const unsubTick = subscribeDisplayMs(setMs);
    const unsubStore = deadlineStore.subscribe(() => {
      lastDisplayBucket = -1;
      emitDisplayMs();
    });
    return () => {
      unsubTick();
      unsubStore();
    };
  }, [enabled, life.ready, life.deadlineEpochMs]);

  if (!life.ready) return life.displayMs;
  return ms;
}

/**
 * Isolated HUD digits. Writes textContent at 100Hz so Snatch/map commits
 * cannot stall the chip behind a React setState.
 */
export function LifeClockText({
  className,
  style,
  enabled = true,
}: {
  className?: string;
  style?: CSSProperties;
  enabled?: boolean;
}) {
  const life = useLife();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const write = (ms: number) => {
      el.textContent = formatCountdownClock(ms);
    };
    write(Math.max(0, deadlineStore.epochMs - clockNow()));
    if (!enabled || !life.ready) return;
    lastDisplayBucket = -1;
    const unsubTick = subscribeDisplayMs(write);
    const unsubStore = deadlineStore.subscribe(() => {
      lastDisplayBucket = -1;
      emitDisplayMs();
    });
    return () => {
      unsubTick();
      unsubStore();
    };
  }, [enabled, life.ready, life.deadlineEpochMs]);

  return (
    <span ref={ref} data-life-clock className={className} style={style}>
      {formatCountdownClock(Math.max(0, deadlineStore.epochMs - clockNow()))}
    </span>
  );
}

export { formatLifeMs, formatLifeSeconds } from "@/lib/lifePersistence";
