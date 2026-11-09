"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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

export type LifeFlash = {
  id: number;
  deltaT: number;
} | null;

type LifeContextValue = {
  ready: boolean;
  error: string | null;
  mode: "mock" | "live" | null;
  deadlineEpochMs: number;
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
  /** Soft tick value for display (raf-driven). */
  displayMs: number;
};

const LifeContext = createContext<LifeContextValue | null>(null);

export type LifeProviderProps = {
  accessToken?: string;
  children: ReactNode;
};

export function LifeProvider({ accessToken, children }: LifeProviderProps) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"mock" | "live" | null>(null);
  const [deadlineEpochMs, setDeadlineEpochMs] = useState(() =>
    Date.now() + INITIAL_LIFE_SECONDS * 1_000
  );
  const [holdings, setHoldingsState] = useState<PersistedHoldings>(defaultHoldings);
  const [flash, setFlash] = useState<LifeFlash>(null);
  const [displayMs, setDisplayMs] = useState(INITIAL_LIFE_SECONDS * 1_000);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineRef = useRef(deadlineEpochMs);
  deadlineRef.current = deadlineEpochMs;

  const applyDeadline = useCallback((next: number, persist = true) => {
    setDeadlineEpochMs(next);
    deadlineRef.current = next;
    if (persist) writeDeadline(next);
    const snap = remainingFromDeadline(next);
    setDisplayMs(snap.remainingMs);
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

  const resetAfterDeath = useCallback(() => {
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

        // Soft sync with API when available (live). Mock responses are ignored
        // so they never reset a durable local deadline back to 24h.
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
          // Only trust live authenticated sync to overwrite local deadline.
          if (accessToken && data && !("error" in data)) {
            // Heuristic: if Supabase env present + token, treat as live.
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

      // First visit: try API, else seed 24h and persist.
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
            // Unauthenticated / mock path without stored life: seed locally.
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
        // Server down mid-bootstrap — still seed durable mock life.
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

  // rAF countdown from durable deadline.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const left = Math.max(0, deadlineRef.current - Date.now());
      setDisplayMs(left);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [deadlineEpochMs]);

  const snap = remainingFromDeadline(deadlineEpochMs);
  const isDead = snap.isDead || displayMs <= 0;

  const value = useMemo<LifeContextValue>(
    () => ({
      ready,
      error,
      mode,
      deadlineEpochMs,
      remainingMs: displayMs,
      remainingTimeT: displayMs / 1_000,
      isDead,
      holdings,
      flash,
      adjustLifeSeconds,
      syncFromServer,
      setHoldings,
      resetAfterDeath,
      displayMs,
    }),
    [
      ready,
      error,
      mode,
      deadlineEpochMs,
      displayMs,
      isDead,
      holdings,
      flash,
      adjustLifeSeconds,
      syncFromServer,
      setHoldings,
      resetAfterDeath,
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

export { formatLifeMs, formatLifeSeconds } from "@/lib/lifePersistence";
