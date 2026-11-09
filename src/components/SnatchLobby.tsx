"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TimeSnatchArena } from "@/components/TimeSnatchArena";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import {
  formatDeltaSeconds,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import { createMockSnatchClient } from "@/lib/mockSnatchClient";
import { mockLifeHeaders } from "@/lib/mockLifeHeader";
import type {
  SnatchMatchResponse,
  SnatchMatchRow,
  SnatchSessionResponse,
} from "@/lib/snatchApi";
import {
  asSnatchClient,
  createBrowserSupabase,
  supabaseBrowserEnvPresent,
} from "@/lib/supabaseBrowser";
import type {
  ArenaSyncState,
  PlayerSeat,
  SupabaseClientLike,
} from "@/lib/timeSnatchChannel";
import {
  SNATCH_STAKE_PRESETS_T,
  SNATCH_STAKE_T,
  canAffordStake,
  normalizeStakeT,
} from "@/lib/timeSnatchRules";
import { recordSnatchOutcome } from "@/lib/playerStats";
import {
  VIP_ENTRY_FEE_T,
  addWastedT,
  getPrestigeItem,
  readPrestigeSnapshot,
} from "@/lib/prestige";

const STAKE_PRESET_KEYS = [
  "snatchStakePreset10",
  "snatchStakePreset30",
  "snatchStakePreset60",
] as const;

export type SnatchLobbyProps = {
  accessToken?: string;
};

type Phase =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | {
      kind: "lobby";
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
      kind: "arena";
      session: SnatchSessionResponse;
      match: SnatchMatchRow;
      seat: PlayerSeat;
      userId: string;
      mode: "mock" | "live";
    }
  | {
      kind: "result";
      session: SnatchSessionResponse;
      outcome: "win" | "lose" | "draw";
      deltaT: number;
      remainingTimeT: number;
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

function matchToSeed(
  match: SnatchMatchRow,
  _seat: PlayerSeat
): Partial<ArenaSyncState> {
  return {
    status: match.status,
    playerA: match.playerA,
    playerB: match.playerB,
    matchLifeA: match.matchLifeA,
    matchLifeB: match.matchLifeB,
    damageDealtA: match.damageDealtA,
    damageDealtB: match.damageDealtB,
    roundNumber: match.roundNumber,
    startedAtMs: match.startedAt ? Date.parse(match.startedAt) : null,
    endsAtMs: match.endsAt ? Date.parse(match.endsAt) : null,
    channelName: match.channelName,
    outcome: null,
    winnerId: match.winnerId,
  };
}

export function SnatchLobby({ accessToken }: SnatchLobbyProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const lifeRef = useRef(life);
  lifeRef.current = life;
  const [stakeT, setStakeT] = useState<number>(SNATCH_STAKE_T);
  const [customOpen, setCustomOpen] = useState(false);
  const [customMinutesStr, setCustomMinutesStr] = useState("30");
  const stakeLabel = formatDurationSeconds(stakeT, locale);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const stakeRef = useRef(stakeT);
  stakeRef.current = stakeT;
  const [roomCode, setRoomCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [vipActive, setVipActive] = useState(false);
  const [titleLabel, setTitleLabel] = useState<string | null>(null);
  const [vipPrefOn, setVipPrefOn] = useState(false);
  /** Whole seconds — avoid reloading lobby on every rAF tick. */
  const lifeSeconds = Math.floor(life.remainingTimeT);

  const applyStake = useCallback(
    (next: number) => {
      const remaining = Math.floor(lifeRef.current.remainingTimeT);
      const normalized = normalizeStakeT(next, Math.max(remaining, next));
      setStakeT(normalized);
      setCustomOpen(false);
      setPhase((prev) => {
        if (prev.kind !== "lobby") return prev;
        const vipExtra =
          readPrestigeSnapshot().hasVipPass &&
          readPrestigeSnapshot().vipPref
            ? VIP_ENTRY_FEE_T
            : 0;
        const need = normalized + vipExtra;
        const remainingTimeT =
          prev.session.mode === "mock"
            ? Math.floor(lifeRef.current.remainingTimeT)
            : prev.session.remainingTimeT;
        const isDead =
          prev.session.mode === "mock"
            ? lifeRef.current.isDead
            : prev.session.isDead;
        return {
          ...prev,
          session: {
            ...prev.session,
            stakeT: normalized,
            remainingTimeT,
            isDead,
            canAffordStake: !isDead && remainingTimeT >= need,
          },
        };
      });
    },
    []
  );

  const applyCustomStake = useCallback(() => {
    const minutes = Number(customMinutesStr);
    if (!(minutes > 0) || !Number.isFinite(minutes)) {
      setFlash(t("snatchStakeCustomHint"));
      return;
    }
    const remaining = Math.floor(lifeRef.current.remainingTimeT);
    const requested = Math.floor(minutes * 60);
    const normalized = normalizeStakeT(requested, remaining);
    if (!canAffordStake(remaining, normalized)) {
      setFlash(t("snatchStakeUnaffordable"));
      return;
    }
    setCustomMinutesStr(String(Math.max(1, Math.floor(normalized / 60))));
    applyStake(normalized);
  }, [applyStake, customMinutesStr, t]);

  useEffect(() => {
    const snap = readPrestigeSnapshot();
    const item = snap.titleId ? getPrestigeItem(snap.titleId) : null;
    setTitleLabel(item ? t(item.nameKey) : null);
    setVipPrefOn(snap.hasVipPass && snap.vipPref);
  }, [t, life.flash]);

  const loadSession = useCallback(async () => {
    setPhase({ kind: "loading" });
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
        enterLobby({
          mode: "mock",
          remainingTimeT: Math.floor(snap.remainingTimeT),
          isDead: snap.isDead,
          canAffordStake: !snap.isDead && snap.remainingTimeT >= entryNeed,
          stakeT: chosen,
          note: "Offline mock lobby — server unreachable.",
        });
        return;
      }
      const session = (await res.json()) as SnatchSessionResponse;
      enterLobby(session);
    } catch {
      enterLobby({
        mode: "mock",
        remainingTimeT: Math.floor(snap.remainingTimeT),
        isDead: snap.isDead,
        canAffordStake: !snap.isDead && snap.remainingTimeT >= entryNeed,
        stakeT: chosen,
        note: "Offline mock lobby — server unreachable.",
      });
    }
  }, [accessToken]);

  useEffect(() => {
    if (!life.ready) return;
    void loadSession();
  }, [life.ready, loadSession]);

  // Soft-update mock eligibility from durable life without remounting lobby.
  useEffect(() => {
    if (!life.ready) return;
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
  }, [life.ready, lifeSeconds, life.isDead, stakeT]);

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
    (data: SnatchMatchResponse, session: SnatchSessionResponse) => {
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
        setPhase({
          kind: "arena",
          session: nextSession,
          match: data.match,
          seat: data.seat,
          userId: data.userId,
          mode: data.mode,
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
    [life]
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

  const onCreate = async (simulateOpponent: boolean) => {
    const current = phaseRef.current;
    if (current.kind !== "lobby") return;
    if (!burnVipIfNeeded()) return;
    const data = await postMatch("/api/snatch/create", {
      simulateOpponent,
      stakeT: stakeRef.current,
    });
    if (data) enterFromMatch(data, current.session);
  };

  const onQueue = async () => {
    const current = phaseRef.current;
    if (current.kind !== "lobby") return;
    if (!burnVipIfNeeded()) return;
    // Mock Try Live: queue always pairs a bot — same path as create(bot).
    const data = await postMatch("/api/snatch/queue", {
      stakeT: stakeRef.current,
    });
    if (data) enterFromMatch(data, current.session);
  };

  const onJoin = async () => {
    const current = phaseRef.current;
    if (current.kind !== "lobby") return;
    if (!burnVipIfNeeded()) return;
    const code = roomCode.trim();
    if (!code) {
      setFlash(t("snatchEnterCode"));
      return;
    }
    const data = await postMatch("/api/snatch/join", { roomCode: code });
    if (data) enterFromMatch(data, current.session);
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
      setPhase({
        kind: "arena",
        session: {
          ...phase.session,
          remainingTimeT: data.remainingTimeT,
          mode: data.mode,
        },
        match: data.match,
        seat: data.seat,
        userId: data.userId,
        mode: data.mode,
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

  const onSimulateFromWaiting = async () => {
    if (phase.kind !== "waiting") return;
    if (phase.session.mode === "mock") {
      const data = await postMatch("/api/snatch/create", {
        simulateOpponent: true,
      });
      if (data) enterFromMatch(data, phase.session);
      return;
    }
    setFlash("Waiting for a real opponent to join this room code.");
  };

  const onSettled = useCallback(
    (info: {
      outcome: "a" | "b" | "draw" | null;
      seat: PlayerSeat;
      winnerId: string | null;
    }) => {
      setPhase((prev) => {
        if (prev.kind !== "arena") return prev;
        const stake = prev.match.stakeT;
        const postLock = prev.session.remainingTimeT;
        let outcome: "win" | "lose" | "draw" = "draw";
        let deltaT = 0;
        let remainingTimeT = postLock;
        let chipDelta = 0;
        if (info.outcome === "draw" || info.outcome == null) {
          outcome = "draw";
          deltaT = 0;
          remainingTimeT = postLock + stake;
          chipDelta = stake; // refund
        } else if (info.outcome === prev.seat) {
          outcome = "win";
          deltaT = stake;
          remainingTimeT = postLock + stake * 2;
          chipDelta = stake * 2;
        } else {
          outcome = "lose";
          deltaT = -stake;
          remainingTimeT = postLock;
          chipDelta = 0;
        }
        // Apply pot/refund to durable deadline immediately.
        if (chipDelta !== 0) {
          queueMicrotask(() => life.adjustLifeSeconds(chipDelta));
        }
        // Durable Home achievements (winnings / wins / win rate).
        recordSnatchOutcome(outcome, deltaT);
        return {
          kind: "result",
          session: prev.session,
          outcome,
          deltaT,
          remainingTimeT,
        };
      });
    },
    [life]
  );

  const arenaClient: SupabaseClientLike | null = useMemo(() => {
    if (phase.kind !== "arena") return null;
    if (phase.mode === "mock" || !supabaseBrowserEnvPresent()) {
      return createMockSnatchClient({
        matchId: phase.match.id,
        userId: phase.userId,
        seat: phase.seat,
        channelName: phase.match.channelName,
        seed: matchToSeed(phase.match, phase.seat),
      });
    }
    const client = createBrowserSupabase(accessToken);
    return client ? asSnatchClient(client) : null;
  }, [phase, accessToken]);

  if (!life.ready || phase.kind === "loading") {
    return (
      <p className="font-mono text-sm tracking-wide text-[color:var(--muted)]">
        {t("snatchChecking")}
      </p>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[color:var(--danger)]" role="alert">
          {phase.message}
        </p>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="border border-[color:var(--line)] px-4 py-2 text-sm text-[color:var(--ink)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
        >
          {t("snatchRetry")}
        </button>
      </div>
    );
  }

  if (phase.kind === "result") {
    const resultStake = formatDurationSeconds(
      phase.session.stakeT ?? stakeT,
      locale
    );
    const label =
      phase.outcome === "win"
        ? t("snatchWin", { stake: resultStake })
        : phase.outcome === "lose"
          ? t("snatchLose", { stake: resultStake })
          : t("snatchDraw");
    return (
      <div>
        <p className="font-display text-5xl tracking-[0.04em] text-[color:var(--ink)]">
          {t("snatchResult")}
        </p>
        <p className="mt-5 text-lg text-[color:var(--ink)]">{label}</p>
        <p
          className={`mt-3 font-mono text-3xl tabular-nums ${
            phase.deltaT > 0
              ? "text-[color:var(--gain)]"
              : phase.deltaT < 0
                ? "text-[color:var(--danger)]"
                : "text-[color:var(--muted)]"
          }`}
        >
          {formatDeltaSeconds(phase.deltaT, locale)}
        </p>
        <p className="mt-4 text-sm text-[color:var(--muted)]">
          {t("snatchLifeNow")}{" "}
          {formatDurationSeconds(phase.remainingTimeT, locale)}
        </p>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="mt-8 border border-[color:var(--accent)] bg-[color:var(--accent)] px-6 py-3 text-sm font-semibold text-[color:var(--death-ink)] transition hover:bg-[color:var(--accent-deep)]"
        >
          {t("snatchReturnLobby")}
        </button>
      </div>
    );
  }

  if (phase.kind === "arena" && arenaClient) {
    return (
      <TimeSnatchArena
        supabase={arenaClient}
        matchId={phase.match.id}
        userId={phase.userId}
        seat={phase.seat}
        channelName={phase.match.channelName}
        stakeT={phase.match.stakeT}
        initialState={matchToSeed(phase.match, phase.seat)}
        onSettled={onSettled}
        onReturnToLobby={() => void loadSession()}
      />
    );
  }

  if (phase.kind === "waiting" || phase.kind === "staking") {
    return (
      <div className="mx-auto max-w-lg space-y-6">
        <div className="border border-[color:var(--line)] bg-[color:var(--surface)] px-5 py-7">
          <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
            {phase.kind === "waiting"
              ? t("snatchWaiting")
              : t("snatchLockStakes")}
          </p>
          <p className="mt-3 font-display text-4xl tracking-[0.04em] text-[color:var(--accent)]">
            {phase.match.roomCode}
          </p>
          <p className="mt-4 text-sm text-[color:var(--muted)]">
            {t("snatchSeat")} {phase.seat.toUpperCase()} · {t("snatchStatus")}{" "}
            {phase.match.status}
            {phase.match.playerB
              ? ` · ${t("snatchOpponentSeated")}`
              : ` · ${t("snatchWaitingOpponent")}`}
          </p>
        </div>

        {phase.kind === "waiting" && !phase.match.playerB && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSimulateFromWaiting()}
            className="w-full border border-[color:var(--line)] px-4 py-4 text-sm font-semibold text-[color:var(--ink)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)] disabled:opacity-50"
          >
            {phase.session.mode === "mock"
              ? t("snatchSimulate")
              : t("snatchStillWaiting")}
          </button>
        )}

        {(phase.kind === "staking" || phase.match.playerB) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onLock()}
            className="btn-primary w-full min-h-14"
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
          className="text-sm text-[color:var(--muted)] underline-offset-4 hover:text-[color:var(--accent)] hover:underline"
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
  const isCustomStake = !(SNATCH_STAKE_PRESETS_T as readonly number[]).includes(
    stakeT
  );

  return (
    <div className="mx-auto max-w-lg space-y-8">
      {(titleLabel || vipPrefOn || vipActive) && (
        <div className="flex flex-wrap items-center gap-2">
          {titleLabel ? (
            <span className="font-prestige border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 px-2.5 py-1 text-[12px] font-semibold tracking-wide text-[color:var(--accent)]">
              {titleLabel}
            </span>
          ) : null}
          {vipPrefOn || vipActive ? (
            <span className="bg-[color:var(--ink)] px-2.5 py-1 text-[11px] font-bold tracking-wide text-[color:var(--bg-0)]">
              {t("prestigeVipBadge")}
              {vipPrefOn
                ? ` · +${formatDurationSeconds(VIP_ENTRY_FEE_T, locale)}`
                : ""}
            </span>
          ) : null}
        </div>
      )}

      <section className="stake-mark relative overflow-hidden border border-[color:var(--accent)]/50 px-5 py-6">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_0%,rgba(196,30,58,0.25),transparent_55%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 border border-[color:var(--accent)]/25"
        />
        <p className="eyebrow relative">{t("snatchStakePick")}</p>
        <p className="relative mt-2 font-display text-5xl tracking-[0.05em] text-[color:var(--accent)]">
          {formatDurationSeconds(session.stakeT, locale)}
        </p>
        <p className="relative mt-2 font-mono text-sm tabular-nums text-[color:var(--muted)]">
          {t("snatchPot")}: {formatDurationSeconds(session.stakeT * 2, locale)}
        </p>

        <div
          role="group"
          aria-label={t("snatchStakePick")}
          className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {SNATCH_STAKE_PRESETS_T.map((preset, i) => {
            const affordable =
              !session.isDead && session.remainingTimeT >= preset;
            const selected = !customOpen && stakeT === preset;
            return (
              <button
                key={preset}
                type="button"
                disabled={busy || session.isDead}
                onClick={() => {
                  if (!affordable) {
                    setFlash(t("snatchStakeUnaffordable"));
                    return;
                  }
                  applyStake(preset);
                }}
                className={`min-h-11 px-2 text-[12px] font-semibold tracking-wide transition active:scale-[0.98] disabled:opacity-40 ${
                  selected
                    ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                    : affordable
                      ? "border border-[color:var(--ink)]/25 bg-[color:var(--surface)] text-[color:var(--ink)]"
                      : "border border-[color:var(--danger)]/30 bg-[color:var(--danger)]/10 text-[color:var(--danger)]"
                }`}
              >
                {t(STAKE_PRESET_KEYS[i]!)}
              </button>
            );
          })}
          <button
            type="button"
            disabled={busy || session.isDead}
            onClick={() => {
              setCustomOpen(true);
              setCustomMinutesStr(
                String(Math.max(1, Math.floor(stakeT / 60)))
              );
            }}
            className={`min-h-11 px-2 text-[12px] font-semibold tracking-wide transition active:scale-[0.98] disabled:opacity-40 ${
              customOpen || isCustomStake
                ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                : "border border-[color:var(--ink)]/25 bg-[color:var(--surface)] text-[color:var(--ink)]"
            }`}
          >
            {t("snatchStakeCustom")}
          </button>
        </div>

        {customOpen ? (
          <div className="relative mt-3 flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">{t("snatchStakeCustomHint")}</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={customMinutesStr}
                onChange={(e) => setCustomMinutesStr(e.target.value)}
                placeholder={t("snatchStakeCustomHint")}
                className="min-h-11 w-full border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-3 font-mono text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={applyCustomStake}
              className="shrink-0 border border-[color:var(--accent)] bg-[color:var(--accent)] px-4 text-[12px] font-semibold text-[color:var(--death-ink)] disabled:opacity-40"
            >
              {t("snatchStakeCustomApply")}
            </button>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <p className="eyebrow">{t("snatchRequirements")}</p>
        <ul className="panel divide-y divide-[color:var(--line)] text-sm">
          <li className="flex items-center justify-between px-4 py-3">
            <span className="text-[color:var(--muted)]">
              {t("snatchRemaining")}
            </span>
            <span
              className={`font-mono text-right ${
                session.canAffordStake
                  ? "text-[color:var(--accent)]"
                  : "text-[color:var(--danger)]"
              }`}
            >
              {formatDurationSeconds(session.remainingTimeT, locale)}
              <span className="mt-0.5 block text-[11px] text-[color:var(--muted)]">
                {session.canAffordStake
                  ? t("snatchAffordOk")
                  : t("snatchTooLow")}
              </span>
            </span>
          </li>
          <li className="flex items-center justify-between px-4 py-3">
            <span className="text-[color:var(--muted)]">{t("snatchAlive")}</span>
            <span
              className={
                session.isDead
                  ? "text-[color:var(--danger)]"
                  : "text-[color:var(--gain)]"
              }
            >
              {session.isDead ? t("snatchAliveDead") : t("snatchAliveOk")}
            </span>
          </li>
        </ul>
        {!blocked ? (
          <p className="text-sm text-[color:var(--gain)]">{t("snatchReady")}</p>
        ) : null}
      </section>

      {blocked ? (
        <div className="space-y-3 border border-[color:var(--danger)]/40 bg-[color:var(--danger)]/10 px-4 py-4">
          <p className="text-sm text-[color:var(--danger)]">
            {t("snatchBlocked", { stake: stakeLabel })}
          </p>
          {!session.isDead && shortfall > 0 ? (
            <p className="font-mono text-xs text-[color:var(--danger)]">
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
              className="btn-primary w-full"
            >
              {t("snatchMockTopUp")}
            </button>
          ) : null}
          {flash ? (
            <p className="text-xs text-[color:var(--muted)]">{flash}</p>
          ) : null}
        </div>
      ) : (
        <div className="relative z-20 space-y-3 pb-14">
          {session.mode === "mock" ? (
            <>
              <button
                type="button"
                data-testid="snatch-create-bot"
                disabled={busy}
                onClick={() => void onCreate(true)}
                className="btn-primary w-full min-h-14 text-base tracking-wide"
              >
                {busy ? t("snatchMatching") : t("snatchCreateBot")}
              </button>
              <button
                type="button"
                data-testid="snatch-queue"
                disabled={busy}
                onClick={() => void onQueue()}
                className="btn-steel w-full min-h-14"
              >
                {busy ? t("snatchMatching") : t("snatchQueue")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="snatch-queue"
                disabled={busy}
                onClick={() => void onQueue()}
                className="btn-primary w-full min-h-14 text-base tracking-wide"
              >
                {busy ? t("snatchMatching") : t("snatchQueue")}
              </button>
              <button
                type="button"
                data-testid="snatch-create"
                disabled={busy}
                onClick={() => void onCreate(false)}
                className="btn-steel w-full min-h-14"
              >
                {t("snatchCreate")}
              </button>
            </>
          )}

          <div className="flex gap-2 pt-2">
            <input
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder={t("snatchRoomCode")}
              maxLength={8}
              className="min-w-0 flex-1 border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-3 py-3 font-mono text-sm uppercase tracking-widest text-[color:var(--ink)] placeholder:text-[color:var(--muted)] focus:border-[color:var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void onJoin()}
              className="shrink-0 border border-[color:var(--ink)]/25 px-5 py-3 text-sm font-semibold text-[color:var(--ink)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)] disabled:opacity-50"
            >
              {t("snatchJoin")}
            </button>
          </div>
        </div>
      )}

      
        {flash ? (
          <p className="text-center text-sm text-[color:var(--danger)]">
            {flash}
          </p>
        ) : null}
      
    </div>
  );
}

export default SnatchLobby;
