"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { TimeSnatchArena } from "@/components/TimeSnatchArena";
import { SnatchResultScreen } from "@/components/SnatchResultScreen";
import dynamic from "next/dynamic";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import { mockLifeHeaders } from "@/lib/mockLifeHeader";
import { setSnatchDeathDefer } from "@/lib/snatchDeathDefer";
import type {
  SnatchMatchResponse,
  SnatchMatchRow,
  SnatchSessionResponse,
} from "@/lib/snatchApi";
import type { PlayerSeat } from "@/lib/timeSnatchChannel";
import { INITIAL_LIFE_SECONDS } from "@/lib/lifePersistence";
import {
  SNATCH_STAKE_LIFE_RATIO,
  SNATCH_STAKE_LIFE_RATIO_ABYSS,
  autoStakeFromLife,
  lifePayoutT,
  type MatchOutcome,
} from "@/lib/timeSnatchRules";
import {
  readSnatchStats,
  recordSnatchOutcome,
} from "@/lib/playerStats";
import {
  grantPlayFlex,
  snatchHabitCtaKey,
  snatchMatchesPlayed,
} from "@/lib/playLoop";
import { applyQuestLife, markDailyQuest } from "@/lib/dailyQuests";
import { markFirstQuest } from "@/lib/firstQuests";
import {
  VIP_ENTRY_FEE_T,
  addWastedT,
  getPrestigeItem,
  readPrestigeSnapshot,
} from "@/lib/prestige";
import {
  consumeInventoryItem,
  getInventoryCount,
  lossInsuranceRefundT,
} from "@/lib/inventory";
import {
  addLifetimeEarnedT,
  readProfile,
} from "@/lib/playerProfile";
import {
  applySnatchRatingResult,
  ratingWinPayoutMult,
  readSnatchRating,
} from "@/lib/snatchRating";
import {
  disarmCrashSnapshot,
  saveCrashSnapshot,
} from "@/lib/crashGuard";
import {
  clearSnatchInFlight,
  forfeitSnatchDisconnect,
  markSnatchInFlight,
} from "@/lib/snatchDisconnect";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import { haptic } from "@/lib/haptics";
import { IosToggle } from "@/components/IosToggle";
import {
  rivalDisplayName,
  type BestSnatchRound,
} from "@/lib/bestSnatch";
import { springSoft } from "@/lib/motion";
import { LifeMark } from "@/components/LifeMark";
import { SnatchMatchHistory } from "@/components/SnatchMatchHistory";
import {
  listSnatchMatchHistory,
  type SnatchMatchHistoryEntry,
} from "@/lib/snatchMatchHistory";

const SnatchHowToSheet = dynamic(
  () =>
    import("@/components/SnatchHowToSheet").then((m) => m.SnatchHowToSheet),
  { ssr: false }
);

export type SnatchLobbyProps = {
  accessToken?: string;
  /** False while Snatch pane is keep-alive-hidden. */
  active?: boolean;
  /** Idle-premounted: keep the lobby tree for an instant first tab click. */
  warmed?: boolean;
};

function localLobbySession(
  remainingTimeT: number,
  isDead: boolean,
  stakeT: number,
  vipEntry: boolean,
  note = ""
): SnatchSessionResponse {
  const remaining = Math.floor(remainingTimeT);
  const need = stakeT + (vipEntry ? VIP_ENTRY_FEE_T : 0);
  return {
    mode: "mock",
    remainingTimeT: remaining,
    isDead,
    canAffordStake: !isDead && remaining >= need,
    stakeT,
    note,
  };
}

type Phase =
  | { kind: "error"; message: string }
  | {
      kind: "lobby";
      session: SnatchSessionResponse;
    }
  | {
      kind: "searching";
      session: SnatchSessionResponse;
    }
  | {
      kind: "waiting";
      session: SnatchSessionResponse;
      match: SnatchMatchRow;
      seat: PlayerSeat;
      userId: string;
    }
  | {
      kind: "staking";
      session: SnatchSessionResponse;
      match: SnatchMatchRow;
      seat: PlayerSeat;
      userId: string;
    }
  | {
      kind: "vsIntro";
      session: SnatchSessionResponse;
      match: SnatchMatchRow;
      seat: PlayerSeat;
      userId: string;
      mode: "mock" | "live";
      insuranceArmed: boolean;
      youName: string;
      oppName: string;
      youRating: number;
      oppRating: number;
      youBestStreak: number;
      oppBestStreak: number;
    }
  | {
      kind: "arena";
      session: SnatchSessionResponse;
      match: SnatchMatchRow;
      seat: PlayerSeat;
      userId: string;
      mode: "mock" | "live";
      /** 敗北30%保証 armed for this match (consumed at lock-in). */
      insuranceArmed: boolean;
    }
  | {
      kind: "result";
      session: SnatchSessionResponse;
      outcome: "win" | "lose" | "draw";
      deltaT: number;
      remainingTimeT: number;
      insuranceRefundT?: number;
      stakeT: number;
      baseVictory: number;
      bankBonus: number;
      bankKept: number;
      winsYou: number;
      winsOpp: number;
      bankYou: number;
      bankOpp: number;
      rounds: BestSnatchRound[];
      youName: string;
      oppName: string;
      ratingBefore?: number;
      ratingAfter?: number;
      /** Mid-match life-death forfeit. */
      endReason?: "life_death";
      lifeDeathSide?: "you" | "opp";
      /** Dev Chronos VFX preview — no economy. */
      preview?: boolean;
    };

function authHeaders(
  remainingTimeT: number,
  accessToken?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(mockLifeHeaders(remainingTimeT) as Record<string, string>),
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

export function SnatchLobby({
  accessToken,
  active = true,
  warmed = false,
}: SnatchLobbyProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const lifeRef = useRef(life);
  lifeRef.current = life;
  const [rating, setRating] = useState(1000);
  const [phase, setPhase] = useState<Phase>(() => {
    const stake = autoStakeFromLife(
      INITIAL_LIFE_SECONDS,
      SNATCH_STAKE_LIFE_RATIO
    );
    return {
      kind: "lobby",
      session: localLobbySession(
        INITIAL_LIFE_SECONDS,
        false,
        stake,
        false
      ),
    };
  });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const ratingRef = useRef(rating);
  ratingRef.current = rating;
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [vipActive, setVipActive] = useState(false);
  const [titleLabel, setTitleLabel] = useState<string | null>(null);
  const [vipPrefOn, setVipPrefOn] = useState(false);
  // SSR-safe; hydrate count after mount.
  const [insuranceCount, setInsuranceCount] = useState(0);
  const [abyssCount, setAbyssCount] = useState(0);
  const [youDisplayName, setYouDisplayName] = useState("自分");
  const [insuranceWanted, setInsuranceWanted] = useState(false);
  const [abyssWanted, setAbyssWanted] = useState(false);
  const [insuranceDetailOpen, setInsuranceDetailOpen] = useState(false);
  const [abyssDetailOpen, setAbyssDetailOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [matchHistory, setMatchHistory] = useState<SnatchMatchHistoryEntry[]>(
    []
  );
  const insuranceWantedRef = useRef(false);
  const abyssWantedRef = useRef(false);
  /** Armed for the current match after consume-at-lock-in. */
  const insuranceArmedRef = useRef(false);
  const stakeRatio =
    abyssWanted && abyssCount >= 1
      ? SNATCH_STAKE_LIFE_RATIO_ABYSS
      : SNATCH_STAKE_LIFE_RATIO;
  const stakeT = autoStakeFromLife(
    Math.floor(life.remainingTimeT),
    stakeRatio
  );
  const stakeLabel = formatDurationSeconds(stakeT, locale);
  const stakeRef = useRef(stakeT);
  stakeRef.current = stakeT;
  /** Whole seconds — avoid reloading lobby on every rAF tick. */
  const lifeSeconds = Math.floor(life.remainingTimeT);

  useEffect(() => {
    setRating(readSnatchRating().rating);
    setMatchHistory(listSnatchMatchHistory());
  }, [life.flash, rating, phase.kind]);

  useEffect(() => {
    const syncName = () => setYouDisplayName(readProfile().displayName);
    const snap = readPrestigeSnapshot();
    const item = snap.titleId ? getPrestigeItem(snap.titleId) : null;
    setTitleLabel(item ? t(item.nameKey) : null);
    setVipPrefOn(snap.hasVipPass && snap.vipPref);
    const count = getInventoryCount("loss_insurance_30");
    setInsuranceCount(count);
    if (count < 1) {
      insuranceWantedRef.current = false;
      setInsuranceWanted(false);
    }
    const abyss = getInventoryCount("abyss_stake_90");
    setAbyssCount(abyss);
    if (abyss < 1) {
      abyssWantedRef.current = false;
      setAbyssWanted(false);
    }
    syncName();
    window.addEventListener("time-leak:profile", syncName);
    return () => window.removeEventListener("time-leak:profile", syncName);
  }, [t, life.flash]);

  const refreshInsuranceCount = useCallback(() => {
    const count = getInventoryCount("loss_insurance_30");
    setInsuranceCount(count);
    if (count < 1) {
      insuranceWantedRef.current = false;
      setInsuranceWanted(false);
    }
  }, []);

  const refreshAbyssCount = useCallback(() => {
    const count = getInventoryCount("abyss_stake_90");
    setAbyssCount(count);
    if (count < 1) {
      abyssWantedRef.current = false;
      setAbyssWanted(false);
    }
  }, []);

  /**
   * Consume 1 insurance at match lock-in when lobby toggle was ON.
   * Win/draw: already spent; loss: 30% stake refund applied on settle.
   * Returns whether this match is armed (also mirrored on arena phase + server).
   */
  const armInsuranceIfWanted = useCallback((): boolean => {
    if (!insuranceWantedRef.current) {
      insuranceArmedRef.current = false;
      return false;
    }
    if (getInventoryCount("loss_insurance_30") < 1) {
      insuranceWantedRef.current = false;
      setInsuranceWanted(false);
      insuranceArmedRef.current = false;
      refreshInsuranceCount();
      return false;
    }
    if (!consumeInventoryItem("loss_insurance_30")) {
      insuranceArmedRef.current = false;
      refreshInsuranceCount();
      return false;
    }
    unlockGameAudio();
    playGameSfx("insuranceConsume");
    insuranceArmedRef.current = true;
    insuranceWantedRef.current = false;
    setInsuranceWanted(false);
    refreshInsuranceCount();
    return true;
  }, [refreshInsuranceCount]);

  /** Consume 1 深淵ステーク when lobby toggle was ON — stake already captured at 90%. */
  const armAbyssIfWanted = useCallback((): boolean => {
    if (!abyssWantedRef.current) return false;
    if (getInventoryCount("abyss_stake_90") < 1) {
      abyssWantedRef.current = false;
      setAbyssWanted(false);
      refreshAbyssCount();
      return false;
    }
    if (!consumeInventoryItem("abyss_stake_90")) {
      refreshAbyssCount();
      return false;
    }
    unlockGameAudio();
    playGameSfx("insuranceConsume");
    abyssWantedRef.current = false;
    setAbyssWanted(false);
    refreshAbyssCount();
    return true;
  }, [refreshAbyssCount]);

  const loadSession = useCallback(async () => {
    const cur = phaseRef.current;
    if (cur.kind !== "error" && cur.kind !== "lobby" && "session" in cur) {
      setPhase({ kind: "lobby", session: cur.session });
    }
    refreshInsuranceCount();
    refreshAbyssCount();
    insuranceArmedRef.current = false;
    const snap = lifeRef.current;
    const prestige = readPrestigeSnapshot();
    const chosen = stakeRef.current;
    const entryNeed =
      chosen +
      (prestige.hasVipPass && prestige.vipPref ? VIP_ENTRY_FEE_T : 0);

    const enterLobby = (session: SnatchSessionResponse) => {
      const remainingTimeT =
        session.mode === "mock"
          ? Math.floor(lifeRef.current.remainingTimeT)
          : session.remainingTimeT;
      const isDead =
        session.mode === "mock" ? lifeRef.current.isDead : session.isDead;
      setPhase({
        kind: "lobby",
        session: {
          ...session,
          stakeT: chosen,
          remainingTimeT,
          isDead,
          canAffordStake: !isDead && remainingTimeT >= entryNeed,
        },
      });
    };

    try {
      const res = await fetch("/api/snatch/session", {
        headers: authHeaders(snap.remainingTimeT, accessToken),
        cache: "no-store",
      });
      if (!res.ok) {
        // Soft-fallback to local mock lobby so Try Live survives restarts.
        enterLobby(
          localLobbySession(
            snap.remainingTimeT,
            snap.isDead,
            chosen,
            prestige.hasVipPass && prestige.vipPref,
            "Offline mock lobby — server unreachable."
          )
        );
        return;
      }
      const session = (await res.json()) as SnatchSessionResponse;
      enterLobby(session);
    } catch {
      enterLobby(
        localLobbySession(
          snap.remainingTimeT,
          snap.isDead,
          chosen,
          prestige.hasVipPass && prestige.vipPref,
          "Offline mock lobby — server unreachable."
        )
      );
    }
  }, [accessToken, refreshInsuranceCount, refreshAbyssCount]);

  useEffect(() => {
    if (!life.ready || !active) return;
    let cancelled = false;
    const id = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!cancelled) void loadSession();
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(id);
    };
  }, [life.ready, loadSession, active]);

  // Tab → Snatch default lobby. Never yank out of an active duel.
  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "snatch") return;
      const cur = phaseRef.current;
      if (cur.kind === "arena" && cur.match.status === "active") {
        return;
      }
      setFlash(null);
      setInsuranceDetailOpen(false);
      setAbyssDetailOpen(false);
      window.requestAnimationFrame(() => {
        void loadSession();
      });
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, [loadSession]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") refreshInsuranceCount();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refreshInsuranceCount]);

  const handleConnectionLost = useCallback(() => {
    const cur = phaseRef.current;
    const toast = forfeitSnatchDisconnect({ persistToast: false });
    if (toast) {
      setRating(toast.ratingAfter);
      const delta = toast.ratingAfter - toast.ratingBefore;
      setFlash(
        t("snatchDisconnectToast", {
          before: toast.ratingBefore,
          after: toast.ratingAfter,
          signed: delta > 0 ? `+${delta}` : String(delta),
        })
      );
    }
    disarmCrashSnapshot();
    if (cur.kind !== "error" && "session" in cur) {
      setPhase({ kind: "lobby", session: cur.session });
    } else {
      void loadSession();
    }
  }, [loadSession, t]);

  useEffect(() => {
    const onHide = () => {
      const cur = phaseRef.current;
      if (
        cur.kind !== "searching" &&
        cur.kind !== "waiting" &&
        cur.kind !== "staking" &&
        cur.kind !== "vsIntro" &&
        cur.kind !== "arena"
      ) {
        return;
      }
      forfeitSnatchDisconnect({ persistToast: true });
    };
    const onOffline = () => {
      const cur = phaseRef.current;
      if (cur.kind === "vsIntro" || cur.kind === "arena") {
        handleConnectionLost();
      }
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("offline", onOffline);
    };
  }, [handleConnectionLost]);

  // Soft-update mock eligibility from durable life without remounting lobby.
  useEffect(() => {
    if (!life.ready || !active) return;
    setPhase((prev) => {
      if (prev.kind !== "lobby" || prev.session.mode !== "mock") return prev;
      const remainingTimeT = lifeSeconds;
      const isDead = life.isDead;
      const snap = readPrestigeSnapshot();
      const need =
        stakeT + (snap.hasVipPass && snap.vipPref ? VIP_ENTRY_FEE_T : 0);
      const canAfford = !isDead && remainingTimeT >= need;
      if (
        prev.session.remainingTimeT === remainingTimeT &&
        prev.session.isDead === isDead &&
        prev.session.canAffordStake === canAfford &&
        prev.session.stakeT === stakeT
      ) {
        return prev;
      }
      return {
        ...prev,
        session: {
          ...prev.session,
          remainingTimeT,
          isDead,
          stakeT,
          canAffordStake: canAfford,
        },
      };
    });
  }, [active, life.ready, lifeSeconds, life.isDead, stakeT]);

  /** Burn VIP vanity fee when preferred; returns false if blocked. */
  const burnVipIfNeeded = useCallback((): boolean => {
    const snap = readPrestigeSnapshot();
    if (!snap.hasVipPass || !snap.vipPref) {
      setVipActive(false);
      return true;
    }
    const need = stakeRef.current + VIP_ENTRY_FEE_T;
    if (lifeRef.current.isDead || lifeRef.current.remainingTimeT < need) {
      setFlash(
        t("snatchNeedMore", {
          need: formatDurationSeconds(
            Math.max(0, need - Math.floor(lifeRef.current.remainingTimeT)),
            locale
          ),
          have: formatDurationSeconds(
            Math.floor(lifeRef.current.remainingTimeT),
            locale
          ),
          stake: formatDurationSeconds(need, locale),
        })
      );
      return false;
    }
    life.adjustLifeSeconds(-VIP_ENTRY_FEE_T);
    addWastedT(VIP_ENTRY_FEE_T);
    setVipActive(true);
    return true;
  }, [life, locale, t]);

  const mockTopUpForStake = useCallback(() => {
    const prestige = readPrestigeSnapshot();
    const entryNeed =
      stakeRef.current +
      (prestige.hasVipPass && prestige.vipPref ? VIP_ENTRY_FEE_T : 0);
    const need = Math.max(
      0,
      entryNeed - Math.floor(lifeRef.current.remainingTimeT)
    );
    if (need > 0) life.adjustLifeSeconds(need);
    setFlash(t("snatchMockTopUpHint"));
  }, [life, t]);

  const enterFromMatch = useCallback(
    (
      data: SnatchMatchResponse,
      session: SnatchSessionResponse,
      insuranceArmed: boolean = false
    ) => {
      const local = Math.floor(life.remainingTimeT);
      const delta = data.remainingTimeT - local;
      // Instant chip update when create/queue auto-locks stake (or live sync drift).
      if (delta !== 0) {
        life.adjustLifeSeconds(delta);
      } else if (data.mode === "live") {
        life.syncFromServer({
          remainingTimeT: data.remainingTimeT,
          mode: "live",
        });
      }

      const nextSession: SnatchSessionResponse = {
        ...session,
        mode: data.mode,
        remainingTimeT: data.remainingTimeT,
        stakeT: data.match.stakeT,
        canAffordStake:
          !session.isDead &&
          data.remainingTimeT >= data.match.stakeT,
      };

      if (data.readyForArena && data.match.status === "active") {
        insuranceArmedRef.current = insuranceArmed;
        const youName =
          youDisplayName.trim() || (locale === "en" ? "You" : "自分");
        const oppName = rivalDisplayName(
          data.match.id,
          locale === "en" ? "en" : "ja"
        );
        const youRating =
          (data.seat === "a"
            ? data.match.ratingA
            : data.match.ratingB) ?? ratingRef.current;
        const oppRating =
          (data.seat === "a"
            ? data.match.ratingB
            : data.match.ratingA) ?? ratingRef.current;
        const youBestStreak = readSnatchStats().bestWinStreak;
        // Opp streak is display-only for bots/peers — plausible from rating.
        const oppBestStreak = Math.max(
          0,
          Math.min(12, Math.floor((oppRating - 920) / 55) + (oppRating % 3))
        );
        markSnatchInFlight({
          oppRating,
          ratingBefore: readSnatchRating().rating,
        });
        setPhase({
          kind: "vsIntro",
          session: nextSession,
          match: data.match,
          seat: data.seat,
          userId: data.userId,
          mode: data.mode,
          insuranceArmed,
          youName,
          oppName,
          youRating,
          oppRating,
          youBestStreak,
          oppBestStreak,
        });
        return;
      }

      if (data.match.status === "waiting") {
        setPhase({
          kind: "waiting",
          session: nextSession,
          match: data.match,
          seat: data.seat,
          userId: data.userId,
        });
        return;
      }

      setPhase({
        kind: "staking",
        session: nextSession,
        match: data.match,
        seat: data.seat,
        userId: data.userId,
      });
    },
    [life, locale, youDisplayName]
  );

  const postMatch = useCallback(
    async (path: string, body: Record<string, unknown> = {}) => {
      setBusy(true);
      setFlash(null);
      try {
        const res = await fetch(path, {
          method: "POST",
          headers: authHeaders(lifeRef.current.remainingTimeT, accessToken),
          body: JSON.stringify(body),
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as
          | (SnatchMatchResponse & { error?: string })
          | null;
        if (!res.ok) {
          setFlash(json?.error ?? `request failed (${res.status})`);
          return null;
        }
        return json;
      } catch (err) {
        setFlash(err instanceof Error ? err.message : "request failed");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [accessToken]
  );

  /**
   * Single matchmaking entry: search for a human, then silently fall back
   * to a bot if none appear — never label the opponent as a bot in UI.
   * Also used from result 「もう一回」 so rematch always shows matching wait.
   */
  const onMatchmake = async () => {
    const current = phaseRef.current;
    if (current.kind !== "lobby" && current.kind !== "result") return;
    if (!burnVipIfNeeded()) return;

    const prestige = readPrestigeSnapshot();
    const lifeLeft = Math.floor(lifeRef.current.remainingTimeT);
    const entryNeed =
      stakeRef.current +
      (prestige.hasVipPass && prestige.vipPref ? VIP_ENTRY_FEE_T : 0);
    const session: SnatchSessionResponse = {
      ...current.session,
      remainingTimeT: lifeLeft,
      isDead: lifeRef.current.isDead,
      stakeT: stakeRef.current,
      canAffordStake: !lifeRef.current.isDead && lifeLeft >= entryNeed,
    };

    // Capture stake while abyss toggle still applies (90%), then consume.
    const stake = stakeRef.current;
    const insuranceArmed = armInsuranceIfWanted();
    armAbyssIfWanted();

    saveCrashSnapshot();
    setFlash(null);
    setPhase({ kind: "searching", session: { ...session, stakeT: stake } });
    setBusy(true);

    // Brief search beat so PvP → silent bot feels like real matchmaking.
    await new Promise((r) => setTimeout(r, 1600 + Math.floor(Math.random() * 900)));

    // Prefer open queue (human-first when available).
    let data = await postMatch("/api/snatch/queue", {
      stakeT: stake,
      rating: ratingRef.current,
      insuranceArmed,
    });

    const ready =
      data &&
      (data.readyForArena ||
        data.match.status === "active" ||
        (data.match.playerB != null && data.match.status !== "waiting"));

    if (ready && data) {
      enterFromMatch(data, session, insuranceArmed);
      setBusy(false);
      return;
    }

    // Wait for another player to join this waiting room, then silent bot fill.
    if (data && data.match.status === "waiting" && !data.match.playerB) {
      const waitingId = data.match.id;
      const deadline = Date.now() + 8_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 700));
        try {
          const res = await fetch(
            `/api/snatch/command?matchId=${encodeURIComponent(waitingId)}`,
            { cache: "no-store" }
          );
          const json = (await res.json().catch(() => null)) as
            | { match?: SnatchMatchRow }
            | null;
          if (json?.match && json.match.playerB) {
            enterFromMatch(
              {
                ...data,
                match: json.match,
                readyForArena: json.match.status === "active",
              },
              session,
              insuranceArmed
            );
            setBusy(false);
            return;
          }
        } catch {
          /* keep waiting */
        }
      }
      data = await postMatch("/api/snatch/queue", {
        stakeT: stake,
        rating: ratingRef.current,
        insuranceArmed,
        fillBot: true,
        matchId: waitingId,
      });
      if (data) {
        enterFromMatch(data, session, insuranceArmed);
        setBusy(false);
        return;
      }
    }

    // Silent opponent fill. UI never says "bot".
    data = await postMatch("/api/snatch/create", {
      simulateOpponent: true,
      stakeT: stake,
      rating: ratingRef.current,
      insuranceArmed,
    });
    if (data) {
      enterFromMatch(data, session, insuranceArmed);
    } else {
      disarmCrashSnapshot();
      setPhase({ kind: "lobby", session });
      setFlash(t("snatchMatchFailed"));
    }
    setBusy(false);
  };

  const onLock = async () => {
    if (phase.kind !== "staking" && phase.kind !== "waiting") return;
    const before = Math.floor(life.remainingTimeT);
    const data = await postMatch("/api/snatch/lock", {
      matchId: phase.match.id,
    });
    if (!data) return;

    // Stake deducts immediately from durable life.
    const delta = data.remainingTimeT - before;
    if (delta !== 0) life.adjustLifeSeconds(delta);
    else if (data.match.stakeLockedA || data.match.stakeLockedB) {
      // Fallback: if server already deducted before response, sync absolute.
      life.syncFromServer({
        remainingTimeT: data.remainingTimeT,
        mode: data.mode,
      });
    }

    if (data.readyForArena || data.match.status === "active") {
      const insuranceArmed = armInsuranceIfWanted();
      insuranceArmedRef.current = insuranceArmed;
      const youName =
        youDisplayName.trim() || (locale === "en" ? "You" : "自分");
      const oppName = rivalDisplayName(
        data.match.id,
        locale === "en" ? "en" : "ja"
      );
      const youRating =
        (data.seat === "a" ? data.match.ratingA : data.match.ratingB) ??
        ratingRef.current;
      const oppRating =
        (data.seat === "a" ? data.match.ratingB : data.match.ratingA) ??
        ratingRef.current;
      const youBestStreak = readSnatchStats().bestWinStreak;
      const oppBestStreak = Math.max(
        0,
        Math.min(12, Math.floor((oppRating - 920) / 55) + (oppRating % 3))
      );
      markSnatchInFlight({
        oppRating,
        ratingBefore: readSnatchRating().rating,
      });
      setPhase({
        kind: "vsIntro",
        session: {
          ...phase.session,
          remainingTimeT: data.remainingTimeT,
          mode: data.mode,
        },
        match: data.match,
        seat: data.seat,
        userId: data.userId,
        mode: data.mode,
        insuranceArmed,
        youName,
        oppName,
        youRating,
        oppRating,
        youBestStreak,
        oppBestStreak,
      });
      return;
    }
    setPhase({
      kind: "staking",
      session: {
        ...phase.session,
        remainingTimeT: data.remainingTimeT,
        mode: data.mode,
      },
      match: data.match,
      seat: data.seat,
      userId: data.userId,
    });
    setFlash("Stake locked — waiting…");
  };

  // Defer global DeathOverlay during arena / life-death result.
  useEffect(() => {
    const defer =
      phase.kind === "arena" ||
      phase.kind === "vsIntro" ||
      (phase.kind === "result" &&
        (phase.endReason === "life_death" || life.isDead));
    setSnatchDeathDefer(defer);
    return () => setSnatchDeathDefer(false);
  }, [phase, life.isDead]);

  const onSettled = useCallback(
    (info: {
      outcome: MatchOutcome | null;
      seat: PlayerSeat;
      winnerId: string | null;
      bankA: number;
      bankB: number;
      winsA?: number;
      winsB?: number;
      efficiency: number;
      multiplier: number;
      lifeWon: number;
      baseVictory?: number;
      bankBonus?: number;
      bankKept?: number;
      insuranceRefundT?: number;
      remainingTimeT?: number;
      rounds?: BestSnatchRound[];
      endReason?: "life_death";
      lifeDeathUserId?: string;
    }) => {
      // Compute outside setState — Strict Mode double-invokes updaters and
      // previously cleared insuranceArmedRef before the kept update ran.
      const prev = phaseRef.current;
      if (prev.kind !== "arena") return;
      clearSnatchInFlight();
      disarmCrashSnapshot();

      const stakeA = prev.match.stakeAT ?? prev.match.stakeT;
      const stakeB = prev.match.stakeBT ?? prev.match.stakeT;
      const stake = prev.seat === "a" ? stakeA : stakeB;
      const myRating =
        (prev.seat === "a" ? prev.match.ratingA : prev.match.ratingB) ??
        ratingRef.current;
      const oppRating =
        (prev.seat === "a" ? prev.match.ratingB : prev.match.ratingA) ??
        ratingRef.current;
      const postLock = prev.session.remainingTimeT;
      const matchOutcome: MatchOutcome =
        info.outcome === "a" || info.outcome === "b" || info.outcome === "draw"
          ? info.outcome
          : "draw";
      let outcome: "win" | "lose" | "draw" = "draw";
      if (matchOutcome === "draw") outcome = "draw";
      else if (matchOutcome === prev.seat) outcome = "win";
      else outcome = "lose";

      const winMult =
        outcome === "win" ? ratingWinPayoutMult(myRating, oppRating) : 1;
      const payout = lifePayoutT(
        matchOutcome,
        stake,
        info.bankA,
        info.bankB,
        info.winsA ?? prev.match.winsA,
        info.winsB ?? prev.match.winsB,
        { stakeA, stakeB, winPayoutMult: winMult }
      );
      let chipDelta =
        prev.seat === "a" ? payout.toA : prev.seat === "b" ? payout.toB : 0;

      const ratingBefore = readSnatchRating().rating;
      const nextRating = applySnatchRatingResult(oppRating, outcome);
      const ratingAfter = nextRating.rating;
      setRating(ratingAfter);

      const armed =
        prev.insuranceArmed || insuranceArmedRef.current === true;
      insuranceArmedRef.current = false;

      let insuranceRefundT = 0;
      if (
        typeof info.insuranceRefundT === "number" &&
        info.insuranceRefundT > 0
      ) {
        insuranceRefundT = Math.floor(info.insuranceRefundT);
      } else if (outcome === "lose" && armed) {
        insuranceRefundT = lossInsuranceRefundT(stake);
      }
      if (insuranceRefundT > 0) chipDelta += insuranceRefundT;

      // Net vs pre-match (stake already deducted at lock).
      const netDelta = chipDelta - stake;
      const remainingTimeT =
        typeof info.remainingTimeT === "number" &&
        Number.isFinite(info.remainingTimeT)
          ? Math.floor(info.remainingTimeT)
          : postLock + chipDelta;

      const baseVictory =
        typeof info.baseVictory === "number"
          ? Math.max(0, Math.floor(info.baseVictory))
          : payout.baseVictory;
      const bankBonus =
        typeof info.bankBonus === "number"
          ? Math.max(0, Math.floor(info.bankBonus))
          : payout.bankBonus;
      const bankKept =
        typeof info.bankKept === "number"
          ? Math.max(0, Math.floor(info.bankKept))
          : payout.bankKept;

      // Win: hold payout out of the header until the absorb motion credits it.
      // Loss/draw: apply final balance immediately (no fake drain).
      if (outcome === "win") {
        const absorb = baseVictory + bankBonus;
        const preAbsorb = Math.max(0, remainingTimeT - absorb);
        life.syncFromServer({
          remainingTimeT: preAbsorb,
          mode: prev.mode,
        });
      } else if (
        typeof info.remainingTimeT === "number" &&
        Number.isFinite(info.remainingTimeT)
      ) {
        life.syncFromServer({
          remainingTimeT: Math.floor(info.remainingTimeT),
          mode: prev.mode,
        });
      } else if (chipDelta !== 0) {
        life.adjustLifeSeconds(chipDelta);
      }

      const winsA =
        typeof info.winsA === "number" ? info.winsA : prev.match.winsA;
      const winsB =
        typeof info.winsB === "number" ? info.winsB : prev.match.winsB;
      const winsYou = prev.seat === "a" ? winsA : winsB;
      const winsOpp = prev.seat === "a" ? winsB : winsA;
      const bankYou =
        prev.seat === "a" ? info.bankA : info.bankB;
      const bankOpp =
        prev.seat === "a" ? info.bankB : info.bankA;
      const youName =
        youDisplayName.trim() || (locale === "en" ? "You" : "自分");
      const oppName = rivalDisplayName(
        prev.match.id,
        locale === "en" ? "en" : "ja"
      );
      recordSnatchOutcome(outcome, netDelta, { oppName });
      applyQuestLife(
        markDailyQuest("snatch"),
        lifeRef.current.adjustLifeSeconds
      );
      markFirstQuest("snatch");
      grantPlayFlex("challenger");
      if (outcome === "win") grantPlayFlex("firstWin");
      if (outcome === "win" && chipDelta > 0) {
        addLifetimeEarnedT(chipDelta);
      }
      const lifeDeathSide: "you" | "opp" | undefined =
        info.endReason === "life_death" && info.lifeDeathUserId
          ? info.lifeDeathUserId === prev.userId
            ? "you"
            : "opp"
          : info.endReason === "life_death"
            ? outcome === "lose"
              ? "you"
              : "opp"
            : undefined;
      setPhase({
        kind: "result",
        session: prev.session,
        outcome,
        deltaT: netDelta,
        remainingTimeT,
        insuranceRefundT:
          insuranceRefundT > 0 ? insuranceRefundT : undefined,
        stakeT: stake,
        baseVictory,
        bankBonus,
        bankKept,
        winsYou,
        winsOpp,
        bankYou,
        bankOpp,
        rounds: Array.isArray(info.rounds) ? info.rounds : [],
        youName,
        oppName,
        ratingBefore,
        ratingAfter,
        endReason: info.endReason,
        lifeDeathSide,
      });
    },
    [life, locale, youDisplayName]
  );

  const inMatch =
    phase.kind === "searching" ||
    phase.kind === "waiting" ||
    phase.kind === "staking" ||
    phase.kind === "vsIntro" ||
    phase.kind === "arena";
  if (!active && !inMatch && !warmed) {
    return null;
  }

  if (phase.kind === "error") {
    return (
      <div className="flex h-full min-h-0 flex-col justify-center gap-3">
        <p className="text-sm text-[color:var(--danger)]" role="alert">
          {phase.message}
        </p>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="btn-steel px-4 py-2 text-sm"
        >
          {t("snatchRetry")}
        </button>
      </div>
    );
  }

  if (phase.kind === "result") {
    return (
      <SnatchResultScreen
        outcome={phase.outcome}
        deltaT={phase.deltaT}
        remainingTimeT={phase.remainingTimeT}
        stakeT={phase.stakeT || stakeT}
        baseVictory={phase.baseVictory}
        bankBonus={phase.bankBonus}
        bankKept={phase.bankKept}
        winsYou={phase.winsYou}
        winsOpp={phase.winsOpp}
        bankYou={phase.bankYou}
        bankOpp={phase.bankOpp}
        rounds={phase.rounds}
        youName={phase.youName}
        oppName={phase.oppName}
        insuranceRefundT={phase.insuranceRefundT}
        ratingBefore={phase.ratingBefore}
        ratingAfter={phase.ratingAfter}
        endReason={phase.endReason}
        lifeDeathSide={phase.lifeDeathSide}
        preview={Boolean(phase.preview)}
        onContinue={() => void onMatchmake()}
        onReturnLobby={() => void loadSession()}
      />
    );
  }

  // VS intro ↔ arena: 2.5s crossfade (exit VS + enter arena overlap).
  if (phase.kind === "vsIntro" || phase.kind === "arena") {
    return (
      <div className="relative h-full min-h-0 flex-1 overflow-hidden">
        <AnimatePresence mode="sync">
          {phase.kind === "vsIntro" ? (
            <motion.div
              key="vs-intro"
              className="absolute inset-0 z-10"
              initial={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 2.5, ease: "easeInOut" }}
            >
              <VsIntroScreen
                youName={phase.youName}
                oppName={phase.oppName}
                youRating={phase.youRating}
                oppRating={phase.oppRating}
                youBestStreak={phase.youBestStreak}
                oppBestStreak={phase.oppBestStreak}
                onDone={() => {
                  setPhase({
                    kind: "arena",
                    session: phase.session,
                    match: phase.match,
                    seat: phase.seat,
                    userId: phase.userId,
                    mode: phase.mode,
                    insuranceArmed: phase.insuranceArmed,
                  });
                }}
              />
            </motion.div>
          ) : null}
          {phase.kind === "arena" ? (
            <motion.div
              key="arena"
              className="absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 2.5, ease: "easeInOut" }}
            >
              <TimeSnatchArena
                className="h-full min-h-0 flex-1 border-0"
                match={phase.match}
                userId={phase.userId}
                seat={phase.seat}
                stakeT={phase.match.stakeT}
                insuranceArmed={phase.insuranceArmed}
                youDisplayName={youDisplayName}
                active={active}
                onConnectionLost={handleConnectionLost}
                onSettled={onSettled}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    );
  }

  if (phase.kind === "searching") {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-hidden text-center">
        <p className="font-display text-3xl tracking-[0.08em] text-[color:var(--accent)]">
          {t("snatchSearching")}
        </p>
        <p className="text-sm text-[color:var(--fog)]">{t("snatchSearchingHint")}</p>
        <div className="flex justify-center gap-2" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="inline-block h-2 w-2 animate-pulse rounded-full bg-[color:var(--accent)]"
              style={{ animationDelay: `${i * 0.2}s` }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="text-sm text-[color:var(--fog)] underline-offset-4 hover:text-[color:var(--accent)] hover:underline"
        >
          {t("snatchCancelLobby")}
        </button>
      </div>
    );
  }

  if (phase.kind === "waiting" || phase.kind === "staking") {
    return (
      <div className="flex h-full min-h-0 flex-col justify-center gap-4 overflow-hidden">
        <div className="tl-card px-4 py-5 text-center">
          <p className="eyebrow">
            {phase.kind === "waiting"
              ? t("snatchSearching")
              : t("snatchLockStakes")}
          </p>
          <p className="mt-3 font-display text-2xl tracking-[0.06em] text-[color:var(--accent)]">
            {phase.kind === "waiting"
              ? t("snatchSearchingHint")
              : t("snatchOpponentSeated")}
          </p>
        </div>

        {(phase.kind === "staking" || phase.match.playerB) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onLock()}
            className="btn-primary w-full min-h-12"
          >
            {busy
              ? t("snatchLocking")
              : t("snatchLock", { stake: stakeLabel })}
          </button>
        )}

        {flash && (
          <p className="text-center text-sm text-[color:var(--accent)]">
            {flash}
          </p>
        )}

        <button
          type="button"
          onClick={() => void loadSession()}
          className="text-sm text-[color:var(--fog)] underline-offset-4 hover:text-[color:var(--accent)] hover:underline"
        >
          {t("snatchCancelLobby")}
        </button>
      </div>
    );
  }

  const { session } = phase;
  const blocked = session.isDead || !session.canAffordStake;
  const entryNeed = stakeT + (vipPrefOn ? VIP_ENTRY_FEE_T : 0);
  const shortfall = Math.max(0, entryNeed - session.remainingTimeT);
  const loopStats = readSnatchStats();
  const loopCtaKey = snatchHabitCtaKey(loopStats);
  const loopCta =
    loopCtaKey === "loopDailyStreak"
      ? t(loopCtaKey, { n: loopStats.winStreak })
      : t(loopCtaKey);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
      <header className="shrink-0">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="font-display text-[1.75rem] leading-none tracking-[0.06em] text-[color:var(--ink)]">
              {t("snatchTitle")}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
            {titleLabel ? (
              <span className="font-prestige rounded-[var(--radius-sm)] bg-[color:var(--accent)]/10 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[color:var(--accent)]">
                {titleLabel}
              </span>
            ) : null}
            {vipPrefOn || vipActive ? (
              <span className="bg-[color:var(--steel)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[color:var(--bone)]">
                {t("prestigeVipBadge")}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                unlockGameAudio();
                playGameSfx("uiSoft");
                setHowToOpen(true);
              }}
              className="btn-steel min-h-9 shrink-0 px-3 text-[12px] font-bold text-[color:var(--ink)]"
            >
              {t("snatchHowToOpen")}
            </button>
          </div>
        </div>
        {loopStats.winStreak >= 1 ? (
          <p className="mt-1 text-[12px] font-semibold text-[color:var(--accent)]">
            {t("loopDailyStreakHint", { n: loopStats.winStreak })}
          </p>
        ) : loopStats.lastOutcome === "lose" && loopStats.lastOppName ? (
          <p className="mt-1 text-[12px] font-semibold text-[color:var(--danger)]">
            {t("loopDailyRevengeHint")} · {loopStats.lastOppName}
          </p>
        ) : snatchMatchesPlayed(loopStats) === 0 ? (
          <p className="mt-1 text-[12px] font-semibold text-[color:var(--ink)]/75">
            {t("loopDailyHint")}
          </p>
        ) : loopStats.lastOppName && loopStats.lastOutcome === "win" ? (
          <p className="mt-1 text-[12px] font-semibold text-[color:var(--ink)]/80">
            {t("hitLobbyHeatWin", { opp: loopStats.lastOppName })}
          </p>
        ) : null}
      </header>

      <section className="stake-mark relative shrink-0 overflow-hidden px-3.5 py-3">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_0%,rgba(62,224,138,0.25),transparent_55%)]"
        />
        <div className="relative flex items-baseline justify-between gap-2">
          <p className="eyebrow">{t("snatchAutoStake")}</p>
          <p className="font-mono text-[11px] font-semibold tabular-nums text-[color:var(--fog)]">
            {t("snatchRatingLabel")}{" "}
            <span className="text-[color:var(--accent)]">{rating}</span>
          </p>
        </div>
        <p className="relative mt-1 flex items-center gap-1.5 font-display text-2xl tracking-[0.05em] text-[color:var(--accent)]">
          <LifeMark size={20} />
          {formatDurationSeconds(stakeT || session.stakeT, locale)}
        </p>
        <p className="relative mt-1 text-[11px] leading-snug text-[color:var(--fog)]">
          {t("snatchAutoStakeHint", {
            pct: Math.round(stakeRatio * 100),
          })}
        </p>
      </section>

      <section className="shrink-0">
        <div className="flex items-center gap-2">
          <div
            role={insuranceCount < 1 ? "button" : undefined}
            tabIndex={insuranceCount < 1 ? 0 : undefined}
            onClick={() => {
              if (insuranceCount >= 1) return;
              unlockGameAudio();
              playGameSfx("uiSoft");
              haptic(8);
              setInsuranceDetailOpen(true);
            }}
            className={`tl-card flex min-h-12 min-w-0 flex-1 items-center gap-2.5 px-3 py-2 ${
              insuranceCount < 1
                ? "opacity-40"
                : insuranceWanted
                  ? "shadow-[inset_0_0_0_1px_rgba(62,224,138,0.55)]"
                  : ""
            }`}
          >
            <span
              className="relative flex h-9 w-9 shrink-0 items-center justify-center border"
              style={{
                borderColor: "var(--accent)",
                background:
                  "color-mix(in srgb, var(--accent) 18%, #12161c)",
                boxShadow:
                  insuranceWanted && insuranceCount >= 1
                    ? "0 0 12px color-mix(in srgb, var(--accent) 40%, transparent)"
                    : undefined,
              }}
              aria-hidden
            >
              <svg viewBox="0 0 40 40" width="28" height="28" className="block">
                <path
                  d="M20 5 L32 10 V20 C32 28 26 33 20 35 C14 33 8 28 8 20 V10 Z"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.2"
                />
                <text
                  x="20"
                  y="23"
                  textAnchor="middle"
                  fill="var(--accent)"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  30%
                </text>
              </svg>
              <span className="absolute -right-1.5 -top-1.5 min-w-[1.25rem] rounded-[var(--radius-sm)] bg-[color:var(--surface-strong)] px-1 text-center font-mono text-[11px] font-bold tabular-nums leading-4 text-[color:var(--accent)] shadow-[var(--elev-1)]">
                {t("snatchInsuranceCount", { count: insuranceCount })}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold tracking-wide text-[color:var(--ink)]">
                {t("itemLossInsuranceShort")}
              </span>
              <span
                className={`mt-0.5 block font-mono text-[11px] font-bold tracking-wide ${
                  insuranceWanted && insuranceCount >= 1
                    ? "text-[color:var(--accent)]"
                    : "text-[color:var(--ink)]/70"
                }`}
              >
                {insuranceCount < 1
                  ? t("snatchInsuranceNone")
                  : insuranceWanted
                    ? t("snatchInsuranceOn")
                    : t("snatchInsuranceOff")}
              </span>
            </span>
            <IosToggle
              on={insuranceWanted && insuranceCount >= 1}
              disabled={busy || insuranceCount < 1}
              testId="snatch-insurance-toggle"
              label={`${t("itemLossInsuranceShort")} ${t("snatchInsuranceCount", { count: insuranceCount })}`}
              onChange={(next) => {
                if (insuranceCount < 1) {
                  unlockGameAudio();
                  playGameSfx("uiSoft");
                  setInsuranceDetailOpen(true);
                  return;
                }
                insuranceWantedRef.current = next;
                unlockGameAudio();
                playGameSfx("insuranceToggle");
                setInsuranceWanted(next);
              }}
            />
          </div>
          <button
            type="button"
            aria-label={t("snatchInsuranceDetail")}
            onClick={() => {
              unlockGameAudio();
              playGameSfx("uiSoft");
              setInsuranceDetailOpen(true);
            }}
            className="tl-icon-btn h-11 w-11 shrink-0 text-[13px] font-bold"
          >
            ?
          </button>
        </div>

        <div className="mt-1.5 flex items-center gap-2">
          <div
            role={abyssCount < 1 ? "button" : undefined}
            tabIndex={abyssCount < 1 ? 0 : undefined}
            onClick={() => {
              if (abyssCount >= 1) return;
              unlockGameAudio();
              playGameSfx("uiSoft");
              haptic(8);
              setAbyssDetailOpen(true);
            }}
            className={`tl-card flex min-h-12 min-w-0 flex-1 items-center gap-2.5 px-3 py-2 ${
              abyssCount < 1
                ? "opacity-40"
                : abyssWanted
                  ? "shadow-[inset_0_0_0_1px_rgba(244,63,94,0.55)]"
                  : ""
            }`}
          >
            <span
              className="relative flex h-9 w-9 shrink-0 items-center justify-center border"
              style={{
                borderColor: "#f43f5e",
                background: "color-mix(in srgb, #f43f5e 18%, #12161c)",
                boxShadow:
                  abyssWanted && abyssCount >= 1
                    ? "0 0 12px color-mix(in srgb, #f43f5e 40%, transparent)"
                    : undefined,
              }}
              aria-hidden
            >
              <svg viewBox="0 0 40 40" width="28" height="28" className="block">
                <path
                  d="M8 12 Q20 4 32 12 Q28 28 20 34 Q12 28 8 12 Z"
                  fill="none"
                  stroke="#f43f5e"
                  strokeWidth="2.2"
                />
                <text
                  x="20"
                  y="23"
                  textAnchor="middle"
                  fill="#f43f5e"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  90%
                </text>
              </svg>
              <span className="absolute -right-1.5 -top-1.5 min-w-[1.25rem] rounded-[var(--radius-sm)] bg-[color:var(--surface-strong)] px-1 text-center font-mono text-[11px] font-bold tabular-nums leading-4 text-[#f43f5e] shadow-[var(--elev-1)]">
                {t("snatchInsuranceCount", { count: abyssCount })}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold tracking-wide text-[color:var(--ink)]">
                {t("itemAbyssStakeShort")}
              </span>
              <span
                className={`mt-0.5 block font-mono text-[11px] font-bold tracking-wide ${
                  abyssWanted && abyssCount >= 1
                    ? "text-[#f43f5e]"
                    : "text-[color:var(--ink)]/70"
                }`}
              >
                {abyssCount < 1
                  ? t("snatchInsuranceNone")
                  : abyssWanted
                    ? t("snatchInsuranceOn")
                    : t("snatchInsuranceOff")}
              </span>
            </span>
            <IosToggle
              on={abyssWanted && abyssCount >= 1}
              disabled={busy || abyssCount < 1}
              testId="snatch-abyss-toggle"
              label={`${t("itemAbyssStakeShort")} ${t("snatchInsuranceCount", { count: abyssCount })}`}
              onChange={(next) => {
                if (abyssCount < 1) {
                  unlockGameAudio();
                  playGameSfx("uiSoft");
                  setAbyssDetailOpen(true);
                  return;
                }
                abyssWantedRef.current = next;
                unlockGameAudio();
                playGameSfx("insuranceToggle");
                setAbyssWanted(next);
              }}
            />
          </div>
          <button
            type="button"
            aria-label={t("itemAbyssStake")}
            onClick={() => {
              unlockGameAudio();
              playGameSfx("uiSoft");
              setAbyssDetailOpen(true);
            }}
            className="tl-icon-btn h-11 w-11 shrink-0 text-[13px] font-bold"
          >
            ?
          </button>
        </div>

        <AnimatePresence>
          {insuranceDetailOpen ? (
            <motion.div
              key="ins-detail"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[75] flex items-center justify-center px-5"
              role="dialog"
              aria-modal="true"
              aria-label={t("snatchInsurance")}
            >
              <button
                type="button"
                aria-label={t("snatchInsuranceDetailClose")}
                className="absolute inset-0 bg-black/70"
                onClick={() => setInsuranceDetailOpen(false)}
              />
              <motion.div
                initial={{ opacity: 0.92, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8 }}
                transition={springSoft}
                className="tl-modal relative z-[1] w-full max-w-[320px] px-4 py-4"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center border"
                    style={{
                      borderColor: "var(--accent)",
                      background:
                        "color-mix(in srgb, var(--accent) 18%, #12161c)",
                    }}
                    aria-hidden
                  >
                    <svg viewBox="0 0 40 40" width="32" height="32">
                      <path
                        d="M20 5 L32 10 V20 C32 28 26 33 20 35 C14 33 8 28 8 20 V10 Z"
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="2.2"
                      />
                      <text
                        x="20"
                        y="23"
                        textAnchor="middle"
                        fill="var(--accent)"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="var(--font-mono)"
                      >
                        30%
                      </text>
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-[color:var(--ink)]">
                      {t("snatchInsurance")}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[color:var(--accent)]">
                      {t("snatchInsuranceCount", { count: insuranceCount })}
                      {" · "}
                      {insuranceCount < 1
                        ? t("snatchInsuranceNone")
                        : insuranceWanted
                          ? t("snatchInsuranceOn")
                          : t("snatchInsuranceOff")}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-[13px] leading-snug text-[color:var(--ink)]/90">
                  {t("snatchInsuranceHint")}
                </p>
                <div className="mt-4 flex gap-2">
                  {insuranceCount >= 1 ? (
                    <div className="flex min-h-12 flex-1 items-center justify-between gap-3 px-1">
                      <p className="text-[15px] font-semibold">
                        {insuranceWanted
                          ? t("snatchInsuranceOn")
                          : t("snatchInsuranceOff")}
                      </p>
                      <IosToggle
                        on={insuranceWanted}
                        testId="snatch-insurance-detail-toggle"
                        label={t("itemLossInsuranceShort")}
                        onChange={(next) => {
                          insuranceWantedRef.current = next;
                          unlockGameAudio();
                          playGameSfx("insuranceToggle");
                          setInsuranceWanted(next);
                        }}
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setInsuranceDetailOpen(false)}
                    className="btn-steel min-h-12 flex-1 text-[15px]"
                  >
                    {t("snatchInsuranceDetailClose")}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <SnatchHowToSheet
          open={howToOpen}
          onClose={() => setHowToOpen(false)}
        />

        <AnimatePresence>
          {abyssDetailOpen ? (
            <motion.div
              key="abyss-detail"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[75] flex items-center justify-center px-5"
              role="dialog"
              aria-modal="true"
              aria-label={t("itemAbyssStake")}
            >
              <button
                type="button"
                aria-label={t("snatchInsuranceDetailClose")}
                className="absolute inset-0 bg-black/70"
                onClick={() => setAbyssDetailOpen(false)}
              />
              <motion.div
                initial={{ opacity: 0.92, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8 }}
                transition={springSoft}
                className="tl-modal relative z-[1] w-full max-w-[320px] px-4 py-4"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center border"
                    style={{
                      borderColor: "#f43f5e",
                      background:
                        "color-mix(in srgb, #f43f5e 18%, #12161c)",
                    }}
                    aria-hidden
                  >
                    <svg viewBox="0 0 40 40" width="32" height="32">
                      <path
                        d="M8 12 Q20 4 32 12 Q28 28 20 34 Q12 28 8 12 Z"
                        fill="none"
                        stroke="#f43f5e"
                        strokeWidth="2.2"
                      />
                      <text
                        x="20"
                        y="23"
                        textAnchor="middle"
                        fill="#f43f5e"
                        fontSize="10"
                        fontWeight="700"
                        fontFamily="var(--font-mono)"
                      >
                        90%
                      </text>
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-[color:var(--ink)]">
                      {t("itemAbyssStake")}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#f43f5e]">
                      {t("snatchInsuranceCount", { count: abyssCount })}
                      {" · "}
                      {abyssCount < 1
                        ? t("snatchInsuranceNone")
                        : abyssWanted
                          ? t("snatchInsuranceOn")
                          : t("snatchInsuranceOff")}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-[13px] leading-snug text-[color:var(--ink)]/90">
                  {t("itemAbyssStakeBlurb")}
                </p>
                <div className="mt-4 flex gap-2">
                  {abyssCount >= 1 ? (
                    <div className="flex min-h-12 flex-1 items-center justify-between gap-3 px-1">
                      <p className="text-[15px] font-semibold">
                        {abyssWanted
                          ? t("snatchInsuranceOn")
                          : t("snatchInsuranceOff")}
                      </p>
                      <IosToggle
                        on={abyssWanted}
                        testId="snatch-abyss-detail-toggle"
                        label={t("itemAbyssStakeShort")}
                        onChange={(next) => {
                          abyssWantedRef.current = next;
                          unlockGameAudio();
                          playGameSfx("insuranceToggle");
                          setAbyssWanted(next);
                        }}
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setAbyssDetailOpen(false)}
                    className="btn-steel min-h-12 flex-1 text-[15px]"
                  >
                    {t("snatchInsuranceDetailClose")}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </section>

      <div className="mt-2 flex shrink-0 flex-col gap-3 pb-1">
        {blocked ? (
          <div className="tl-card space-y-2 bg-[color:var(--danger)]/10 px-3 py-2.5">
            <p className="text-[12px] text-[color:var(--danger)]">
              {t("snatchBlocked", { stake: stakeLabel })}
            </p>
            {!session.isDead && shortfall > 0 ? (
              <p className="font-mono text-[11px] text-[color:var(--danger)]">
                {t("snatchNeedMore", {
                  need: formatDurationSeconds(shortfall, locale),
                  have: formatDurationSeconds(session.remainingTimeT, locale),
                  stake: stakeLabel,
                })}
              </p>
            ) : null}
            {session.mode === "mock" && !session.isDead ? (
              <button
                type="button"
                onClick={mockTopUpForStake}
                className="btn-primary w-full min-h-11"
              >
                {t("snatchMockTopUp")}
              </button>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            data-testid="snatch-matchmake"
            disabled={busy}
            onClick={() => {
              haptic(14);
              void onMatchmake();
            }}
            className="btn-primary w-full min-h-14 text-base tracking-wide"
          >
            {busy ? (
              t("snatchMatching")
            ) : (
              <span className="flex flex-col items-center leading-tight">
                <span>{loopCta}</span>
                <span className="mt-0.5 text-[13px] font-semibold tracking-normal">
                  {t("snatchCtaStakeLine", {
                    stake: formatDurationSeconds(entryNeed, locale),
                  })}
                </span>
              </span>
            )}
          </button>
        )}
        {flash ? (
          <p className="text-center text-[12px] text-[color:var(--danger)]">
            {flash}
          </p>
        ) : !blocked ? (
          <p className="text-center text-[12px] font-semibold text-[color:var(--ink)]/80">
            {t("spendRemainingAfter", {
              amount: formatDurationSeconds(
                Math.max(0, session.remainingTimeT - entryNeed),
                locale
              ),
            })}
          </p>
        ) : null}

        <SnatchMatchHistory entries={matchHistory} />

        {process.env.NODE_ENV === "development" ? (
        <button
          type="button"
          data-testid="snatch-chronos-preview"
          onClick={() => {
            const baseVictory = Math.floor(stakeT * 1.5);
            const bankBonus = Math.floor(stakeT * 0.35);
            const net = baseVictory + bankBonus - stakeT;
            unlockGameAudio();
            playGameSfx("uiSoft");
            setPhase({
              kind: "result",
              session,
              outcome: "win",
              deltaT: net,
              remainingTimeT: Math.max(
                0,
                Math.floor(session.remainingTimeT)
              ),
              stakeT,
              baseVictory,
              bankBonus,
              bankKept: 35,
              winsYou: 3,
              winsOpp: 1,
              bankYou: 35,
              bankOpp: 0,
              rounds: [
                {
                  round: 1,
                  commitYou: 12,
                  commitOpp: 8,
                  result: "win",
                  winsYouAfter: 1,
                  winsOppAfter: 0,
                  bankYouAfter: 88,
                  bankOppAfter: 92,
                },
                {
                  round: 2,
                  commitYou: 18,
                  commitOpp: 22,
                  result: "lose",
                  winsYouAfter: 1,
                  winsOppAfter: 1,
                  bankYouAfter: 70,
                  bankOppAfter: 70,
                },
                {
                  round: 3,
                  commitYou: 25,
                  commitOpp: 15,
                  result: "win",
                  winsYouAfter: 2,
                  winsOppAfter: 1,
                  bankYouAfter: 45,
                  bankOppAfter: 55,
                },
                {
                  round: 4,
                  commitYou: 10,
                  commitOpp: 6,
                  result: "win",
                  winsYouAfter: 3,
                  winsOppAfter: 1,
                  bankYouAfter: 35,
                  bankOppAfter: 49,
                },
              ],
              youName: youDisplayName.trim() || (locale === "en" ? "You" : "自分"),
              oppName: rivalDisplayName("chronos-preview", locale === "en" ? "en" : "ja"),
              preview: true,
            });
          }}
          className="mt-1 min-h-9 w-full border border-dashed border-cyan-400/50 bg-cyan-400/5 text-[11px] font-bold tracking-wide text-cyan-200"
        >
          {t("snatchChronosPreviewBtn")}
        </button>
        ) : null}
      </div>
    </div>
  );
}

function VsIntroScreen({
  youName,
  oppName,
  youRating,
  oppRating,
  youBestStreak,
  oppBestStreak,
  onDone,
}: {
  youName: string;
  oppName: string;
  youRating: number;
  oppRating: number;
  youBestStreak: number;
  oppBestStreak: number;
  onDone: () => void;
}) {
  const { t } = useI18n();
  // Parent re-renders every life tick; keep onDone stable so the timer isn't reset.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const advancedRef = useRef(false);

  useEffect(() => {
    unlockGameAudio();
    playGameSfx("uiSoft");
    const id = window.setTimeout(() => {
      if (advancedRef.current) return;
      advancedRef.current = true;
      playGameSfx("lock");
      onDoneRef.current();
    }, 3800);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="relative flex h-full min-h-0 flex-col items-center justify-center overflow-hidden px-3">
      <p className="absolute left-3 top-3 eyebrow text-[color:var(--accent)]">
        {t("snatchVsIntro")}
      </p>

      {/* Diagonal stack — no absolute overlap on VS */}
      <div className="flex w-full max-w-[320px] flex-col gap-3">
        <motion.div
          initial={{ opacity: 0, x: 28, y: -18, scale: 0.9 }}
          animate={{ opacity: 1, x: 12, y: 0, scale: 1 }}
          transition={springSoft}
          className="ml-auto w-[11.5rem] border border-[color:var(--line)] bg-[color:var(--surface)] px-2.5 py-3 text-right"
        >
          <p className="truncate text-[11px] font-bold text-[color:var(--ink)]">
            {oppName}
          </p>
          <p className="mt-1 font-mono text-lg tabular-nums text-[color:var(--ink)]">
            {t("snatchRatingLabel")} {oppRating}
          </p>
          <p className="mt-0.5 text-[10px] text-[color:var(--fog)]">
            {t("snatchBestStreak", { n: oppBestStreak })}
          </p>
        </motion.div>

        <motion.p
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: [0.5, 1.18, 1] }}
          transition={{ duration: 0.55, ease: "easeOut" }}
          className="py-1 text-center font-display text-5xl tracking-[0.18em] text-[color:var(--accent)]"
        >
          VS
        </motion.p>

        <motion.div
          initial={{ opacity: 0, x: -28, y: 18, scale: 0.9 }}
          animate={{ opacity: 1, x: -12, y: 0, scale: 1 }}
          transition={{ ...springSoft, delay: 0.06 }}
          className="mr-auto w-[11.5rem] border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/15 px-2.5 py-3 text-left"
        >
          <p className="truncate text-[11px] font-bold text-[color:var(--accent)]">
            {youName}
          </p>
          <p className="mt-1 font-mono text-lg tabular-nums text-[color:var(--ink)]">
            {t("snatchRatingLabel")} {youRating}
          </p>
          <p className="mt-0.5 text-[10px] text-[color:var(--fog)]">
            {t("snatchBestStreak", { n: youBestStreak })}
          </p>
        </motion.div>
      </div>

      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 1, 1, 0] }}
        transition={{ duration: 2.6, times: [0, 0.2, 0.85, 1] }}
        className="mt-8 font-display text-sm tracking-[0.28em] text-[color:var(--fog)]"
      >
        {t("snatchVsReady")}
      </motion.p>
    </div>
  );
}

export default SnatchLobby;
