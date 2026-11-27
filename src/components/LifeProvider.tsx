"use client";

import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  formatCountdownClock,
  formatCountdownHms,
} from "@/lib/formatDuration";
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
import { useWorld } from "@/components/WorldProvider";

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
   * HUD uses `LifeClockText` (real h/m/s + random decimals).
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

/** Write real h/m/s only. Decimals are CSS-animated, not JS. */
function writeHudHms(): void {
  if (typeof document === "undefined") return;
  const hms = formatCountdownHms(
    Math.max(0, deadlineStore.epochMs - clockNow())
  );
  document.querySelectorAll("[data-life-hms]").forEach((el) => {
    el.textContent = hms;
  });
}

export type LifeProviderProps = {
  accessToken?: string;
  children: ReactNode;
};

export function LifeProvider({ accessToken, children }: LifeProviderProps) {
  const world = useWorld();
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
    writeHudHms();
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
    writeHudHms();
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
    setMode("live");
    void fetch("/api/life/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ reset: true }),
    }).catch(() => undefined);
  }, [applyDeadline, setHoldings]);

  const reviveFromDeath = useCallback(
    (seconds: number) => {
      const add = Math.max(60, Math.floor(seconds));
      pauseAtMs = null;
      writeStoredPauseAt(null);
      setLifePaused(false);
      applyDeadline(Date.now() + add * 1_000, true);
      setError(null);
      void fetch("/api/life/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ reviveSeconds: add }),
      }).catch(() => undefined);
    },
    [applyDeadline]
  );

  useEffect(() => {
    holdIfTutorial();
    if (pauseAtMs != null) {
      setLifePaused(true);
      writeHudHms();
      return;
    }
    const stored = readStoredPauseAt();
    if (stored != null && shouldShowTutorial()) {
      pauseAtMs = stored;
      setLifePaused(true);
      writeHudHms();
    } else if (stored != null) {
      writeStoredPauseAt(null);
    }
  }, []);

  // Hydrate from localStorage first; shared world overwrites once the cookie exists.
  useEffect(() => {
    if (!world.ready) return;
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
      }

      try {
        const headers: HeadersInit = { "Content-Type": "application/json" };
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
        const seed =
          storedDeadline != null && wasBootstrapped()
            ? remainingFromDeadline(storedDeadline).remainingTimeT
            : undefined;
        const res = await fetch("/api/life/sync", {
          method: "POST",
          headers,
          cache: "no-store",
          body: JSON.stringify({ seedRemainingTimeT: seed }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          if (!cancelled) {
            if (storedDeadline == null || !wasBootstrapped()) {
              const fresh = Date.now() + INITIAL_LIFE_SECONDS * 1_000;
              applyDeadline(fresh, true);
            }
            setMode("mock");
            setError(res.status === 401 ? null : body?.error ?? null);
            setReady(true);
          }
          return;
        }
        const data = (await res.json()) as {
          remainingTimeT: number;
          isDead: boolean;
          lastCalculatedAt: string;
          mode?: "mock" | "live";
        };
        if (cancelled) return;
        if (data.mode === "live" && pauseAtMs == null) {
          syncFromServer({
            remainingTimeT: data.remainingTimeT,
            lastCalculatedAt: data.lastCalculatedAt,
            isDead: data.isDead,
            mode: "live",
          });
        } else if (storedDeadline == null || !wasBootstrapped()) {
          const next = deadlineFromRemaining(
            data.remainingTimeT,
            Date.now(),
            data.lastCalculatedAt
          );
          applyDeadline(next, true);
          setMode(data.mode ?? "mock");
        }
        setReady(true);
      } catch {
        if (cancelled) return;
        if (storedDeadline == null || !wasBootstrapped()) {
          const fresh = Date.now() + INITIAL_LIFE_SECONDS * 1_000;
          applyDeadline(fresh, true);
        }
        setMode("mock");
        setError(null);
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accessToken, applyDeadline, syncFromServer, world.ready]);

  useEffect(() => {
    if (!ready || mode !== "live") return;
    const id = window.setInterval(() => {
      void fetch("/api/life/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as {
            remainingTimeT: number;
            isDead: boolean;
            lastCalculatedAt: string;
            mode?: "mock" | "live";
          };
          if (data.mode !== "live" || pauseAtMs != null) return;
          const localT = remainingFromDeadline(deadlineRef.current).remainingTimeT;
          const diff = localT - data.remainingTimeT;
          if (Math.abs(diff) < 2.5) return;
          if (diff > 2.5) {
            void fetch("/api/life/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              cache: "no-store",
              body: JSON.stringify({ deltaT: diff }),
            }).catch(() => undefined);
            return;
          }
          syncFromServer({
            remainingTimeT: data.remainingTimeT,
            lastCalculatedAt: data.lastCalculatedAt,
            isDead: data.isDead,
            mode: "live",
          });
        })
        .catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(id);
  }, [ready, mode, syncFromServer]);

  // Coarse 1Hz tick for tree consumers (Invest cash, Snatch lobby, map).
  // HUD uses LifeClockText (real h/m/s + random decimals).
  useEffect(() => {
    const sync = () => {
      if (pauseAtMs != null) {
        const left = Math.max(0, deadlineRef.current - pauseAtMs);
        setCoarseMs((prev) =>
          Math.floor(prev / 1000) === Math.floor(left / 1000) ? prev : left
        );
        writeHudHms();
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
      writeHudHms();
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

const FRAC_DIGITS = "01234567890123456789";

function LifeFracReel({ variant }: { variant: "a" | "b" }) {
  return (
    <span className={`life-frac-col life-frac-col-${variant}`} aria-hidden>
      <span className="life-frac-strip">
        {FRAC_DIGITS.split("").map((d, i) => (
          <span key={`${variant}-${i}`}>{d}</span>
        ))}
      </span>
    </span>
  );
}

/** Isolated HUD digits — real h/m/s; decimals CSS-spin, no JS rAF. */
export const LifeClockText = memo(function LifeClockText({
  className,
  style,
  enabled = true,
}: {
  className?: string;
  style?: CSSProperties;
  enabled?: boolean;
}) {
  const left = Math.max(0, deadlineStore.epochMs - clockNow());
  if (!enabled) {
    return (
      <span className={className} style={style}>
        {formatCountdownClock(left)}
      </span>
    );
  }
  return (
    <span data-life-clock className={className} style={style}>
      <span data-life-hms suppressHydrationWarning>
        {formatCountdownHms(left)}
      </span>
      <span className="life-frac" data-life-frac aria-hidden>
        <LifeFracReel variant="a" />
        <LifeFracReel variant="b" />
      </span>
    </span>
  );
});

export { formatLifeMs, formatLifeSeconds } from "@/lib/lifePersistence";
