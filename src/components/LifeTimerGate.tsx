"use client";

import { useEffect, useState } from "react";
import { LifeTimer } from "@/components/LifeTimer";

export type LifeSync = {
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
};

export type LifeTimerGateProps = {
  /**
   * Optional bearer token. When omitted, `/api/life/sync` falls back to the
   * mock 24h payload (no Supabase env / unauthenticated sketch).
   */
  accessToken?: string;
};

/**
 * Fetches life state once on mount, then hands it to LifeTimer for local countdown.
 * Do not poll every frame — LifeTimer ticks client-side between syncs.
 */
export function LifeTimerGate({ accessToken }: LifeTimerGateProps) {
  const [life, setLife] = useState<LifeSync | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const headers: HeadersInit = {};
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
        const res = await fetch("/api/life/sync", {
          method: "POST",
          headers,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          if (!cancelled) {
            setError(body?.error ?? `sync failed (${res.status})`);
          }
          return;
        }
        const data = (await res.json()) as LifeSync;
        if (!cancelled) setLife(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "sync failed");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  if (error) {
    return (
      <p className="text-sm text-red-400" role="alert">
        Life sync error: {error}
      </p>
    );
  }

  if (!life) {
    return (
      <p className="font-mono text-sm tracking-wide text-stone-500">
        Syncing life…
      </p>
    );
  }

  return (
    <LifeTimer
      remainingTimeT={life.remainingTimeT}
      isDead={life.isDead}
      lastCalculatedAt={life.lastCalculatedAt}
    />
  );
}

export default LifeTimerGate;
