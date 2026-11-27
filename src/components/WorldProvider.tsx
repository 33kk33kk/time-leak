"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { readProfile } from "@/lib/playerProfile";
import { readDeadline, remainingFromDeadline, wasBootstrapped } from "@/lib/lifePersistence";
import { readSnatchRating } from "@/lib/snatchRating";
import { readSnatchStats } from "@/lib/playerStats";
import {
  postWorldSession,
  type WorldSession,
} from "@/lib/world/client";

type WorldContextValue = {
  ready: boolean;
  mode: "mock" | "live" | null;
  playerId: string;
  displayName: string;
  refreshSession: () => Promise<void>;
};

const WorldContext = createContext<WorldContextValue | null>(null);

export function WorldProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"mock" | "live" | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [displayName, setDisplayName] = useState("自分");

  const refreshSession = useCallback(async () => {
    const profile = readProfile();
    const rating = readSnatchRating();
    const stats = readSnatchStats();
    const seed =
      wasBootstrapped() && readDeadline() != null
        ? remainingFromDeadline(readDeadline()!).remainingTimeT
        : undefined;
    const session: WorldSession | null = await postWorldSession({
      displayName: profile.displayName,
      snatchRating: rating.rating,
      bestStreak: stats.bestWinStreak,
      seedRemainingTimeT: seed,
    });
    if (!session) {
      setMode("mock");
      setReady(true);
      return;
    }
    setMode(session.mode);
    setPlayerId(session.playerId);
    setDisplayName(session.displayName);
    setReady(true);
  }, []);

  useEffect(() => {
    void refreshSession();
    const onProfile = () => {
      void refreshSession();
    };
    window.addEventListener("time-leak:profile", onProfile);
    return () => window.removeEventListener("time-leak:profile", onProfile);
  }, [refreshSession]);

  const value = useMemo<WorldContextValue>(
    () => ({ ready, mode, playerId, displayName, refreshSession }),
    [ready, mode, playerId, displayName, refreshSession]
  );

  return (
    <WorldContext.Provider value={value}>{children}</WorldContext.Provider>
  );
}

export function useWorld(): WorldContextValue {
  const ctx = useContext(WorldContext);
  if (!ctx) {
    return {
      ready: false,
      mode: null,
      playerId: "",
      displayName: "自分",
      refreshSession: async () => undefined,
    };
  }
  return ctx;
}
