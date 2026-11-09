"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TimeSnatchArena } from "@/components/TimeSnatchArena";
import { createMockSnatchClient } from "@/lib/mockSnatchClient";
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
import { SNATCH_STAKE_T } from "@/lib/timeSnatchRules";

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

function formatLife(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function authHeaders(accessToken?: string): HeadersInit {
  const headers: HeadersInit = { "Content-Type": "application/json" };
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
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [roomCode, setRoomCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const res = await fetch("/api/snatch/session", {
        headers: authHeaders(accessToken),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setPhase({
          kind: "error",
          message: body?.error ?? `session failed (${res.status})`,
        });
        return;
      }
      const session = (await res.json()) as SnatchSessionResponse;
      setPhase({ kind: "lobby", session });
    } catch (err) {
      setPhase({
        kind: "error",
        message: err instanceof Error ? err.message : "session failed",
      });
    }
  }, [accessToken]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const enterFromMatch = useCallback(
    (data: SnatchMatchResponse, session: SnatchSessionResponse) => {
      const nextSession: SnatchSessionResponse = {
        ...session,
        mode: data.mode,
        remainingTimeT: data.remainingTimeT,
        canAffordStake:
          !session.isDead && data.remainingTimeT >= SNATCH_STAKE_T,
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
    []
  );

  const postMatch = useCallback(
    async (path: string, body: Record<string, unknown> = {}) => {
      setBusy(true);
      setFlash(null);
      try {
        const res = await fetch(path, {
          method: "POST",
          headers: authHeaders(accessToken),
          body: JSON.stringify(body),
        });
        const json = (await res.json()) as SnatchMatchResponse & {
          error?: string;
        };
        if (!res.ok) {
          setFlash(json.error ?? `request failed (${res.status})`);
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
    if (phase.kind !== "lobby") return;
    const data = await postMatch("/api/snatch/create", { simulateOpponent });
    if (data) enterFromMatch(data, phase.session);
  };

  const onQueue = async () => {
    if (phase.kind !== "lobby") return;
    const data = await postMatch("/api/snatch/queue");
    if (data) enterFromMatch(data, phase.session);
  };

  const onJoin = async () => {
    if (phase.kind !== "lobby") return;
    const code = roomCode.trim();
    if (!code) {
      setFlash("Enter a room code");
      return;
    }
    const data = await postMatch("/api/snatch/join", { roomCode: code });
    if (data) enterFromMatch(data, phase.session);
  };

  const onLock = async () => {
    if (phase.kind !== "staking" && phase.kind !== "waiting") return;
    const data = await postMatch("/api/snatch/lock", {
      matchId: phase.match.id,
    });
    if (!data) return;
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
    setFlash("Stake locked — waiting for opponent to lock…");
  };

  const onSimulateFromWaiting = async () => {
    if (phase.kind !== "waiting") return;
    // Mock: recreate path with simulate; live has no bot — noop message.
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
        // session.remainingTimeT is post-lock (stake already deducted).
        const postLock = prev.session.remainingTimeT;
        let outcome: "win" | "lose" | "draw" = "draw";
        let deltaT = 0; // net vs pre-match
        let remainingTimeT = postLock;
        if (info.outcome === "draw" || info.outcome == null) {
          outcome = "draw";
          deltaT = 0;
          remainingTimeT = postLock + SNATCH_STAKE_T; // refund
        } else if (info.outcome === prev.seat) {
          outcome = "win";
          deltaT = SNATCH_STAKE_T;
          remainingTimeT = postLock + SNATCH_STAKE_T * 2; // pot
        } else {
          outcome = "lose";
          deltaT = -SNATCH_STAKE_T;
          remainingTimeT = postLock; // stake stays in pot
        }
        return {
          kind: "result",
          session: prev.session,
          outcome,
          deltaT,
          remainingTimeT,
        };
      });
    },
    []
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

  if (phase.kind === "loading") {
    return (
      <p className="font-mono text-sm tracking-wide text-stone-500">
        Checking stake eligibility…
      </p>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-red-400" role="alert">
          {phase.message}
        </p>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="border border-white/15 px-4 py-2 text-sm text-stone-300 transition hover:border-life/40 hover:text-life"
        >
          Retry
        </button>
      </div>
    );
  }

  if (phase.kind === "result") {
    const label =
      phase.outcome === "win"
        ? `You won +${SNATCH_STAKE_T}T net`
        : phase.outcome === "lose"
          ? `You lost ${SNATCH_STAKE_T}T`
          : "Draw — stake refunded";
    return (
      <div className="mx-auto max-w-lg border border-life/30 bg-gradient-to-b from-ink-900/80 to-ink-950/90 px-6 py-10 text-center">
        <p className="font-display text-4xl text-life">Result</p>
        <p className="mt-4 text-lg text-stone-100">{label}</p>
        <p
          className={`mt-2 font-mono text-2xl tabular-nums ${
            phase.deltaT > 0
              ? "text-life"
              : phase.deltaT < 0
                ? "text-red-400"
                : "text-stone-400"
          }`}
        >
          {phase.deltaT > 0 ? "+" : ""}
          {phase.deltaT}T
        </p>
        <p className="mt-4 text-sm text-stone-500">
          Life now {formatLife(phase.remainingTimeT)}
        </p>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="mt-8 border border-life/40 bg-life/10 px-5 py-3 text-sm font-medium text-life transition hover:bg-life/20"
        >
          Return to lobby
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
        initialState={matchToSeed(phase.match, phase.seat)}
        onSettled={onSettled}
        onReturnToLobby={() => void loadSession()}
      />
    );
  }

  if (phase.kind === "waiting" || phase.kind === "staking") {
    return (
      <div className="mx-auto max-w-lg space-y-6">
        <div className="border border-white/10 bg-ink-900/50 px-5 py-6">
          <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
            {phase.kind === "waiting" ? "Waiting room" : "Lock stakes"}
          </p>
          <p className="mt-3 font-display text-3xl text-life">
            Room {phase.match.roomCode}
          </p>
          <p className="mt-2 font-mono text-xs text-stone-500">
            {phase.match.id}
          </p>
          <p className="mt-4 text-sm text-stone-400">
            Seat {phase.seat.toUpperCase()} · status {phase.match.status}
            {phase.match.playerB
              ? " · opponent seated"
              : " · waiting for opponent"}
          </p>
        </div>

        {phase.kind === "waiting" && !phase.match.playerB && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSimulateFromWaiting()}
            className="w-full border border-white/15 px-4 py-3 text-sm text-stone-300 transition hover:border-life/40 hover:text-life disabled:opacity-50"
          >
            {phase.session.mode === "mock"
              ? "Simulate opponent + lock"
              : "Still waiting…"}
          </button>
        )}

        {(phase.kind === "staking" || phase.match.playerB) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onLock()}
            className="w-full border border-life/40 bg-life/10 px-4 py-3 text-sm font-medium text-life transition hover:bg-life/20 disabled:opacity-50"
          >
            {busy ? "Locking…" : `Lock stake ${SNATCH_STAKE_T}T`}
          </button>
        )}

        {flash && (
          <p className="text-center text-sm text-amber-200/90">{flash}</p>
        )}

        <button
          type="button"
          onClick={() => void loadSession()}
          className="text-sm text-stone-500 underline-offset-4 hover:text-life hover:underline"
        >
          Cancel → lobby
        </button>
      </div>
    );
  }

  // lobby
  const { session } = phase;
  const blocked = session.isDead || !session.canAffordStake;

  return (
    <div className="mx-auto max-w-lg space-y-8">
      <section className="border border-white/10 bg-gradient-to-br from-ink-900/70 to-transparent px-5 py-6">
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Stake cost
        </p>
        <p className="mt-2 font-display text-5xl text-life">
          {session.stakeT.toLocaleString()}T
        </p>
        <p className="mt-3 text-sm text-stone-400">
          Winner takes the pot ({session.stakeT * 2}T). Draw refunds both.
        </p>
      </section>

      <section className="space-y-3">
        <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
          Requirements
        </p>
        <ul className="space-y-2 text-sm">
          <li className="flex items-center justify-between border-b border-white/5 py-2">
            <span className="text-stone-400">Remaining life</span>
            <span
              className={`font-mono ${
                session.canAffordStake ? "text-life" : "text-red-400"
              }`}
            >
              {formatLife(session.remainingTimeT)}
              {session.canAffordStake ? " ≥ stake" : " — too low"}
            </span>
          </li>
          <li className="flex items-center justify-between border-b border-white/5 py-2">
            <span className="text-stone-400">Alive</span>
            <span className={session.isDead ? "text-red-400" : "text-life"}>
              {session.isDead ? "TIME UP — cannot duel" : "OK"}
            </span>
          </li>
          <li className="flex items-center justify-between py-2 text-stone-500">
            <span>Mode</span>
            <span className="font-mono text-xs uppercase tracking-wider text-stone-400">
              {session.mode}
            </span>
          </li>
        </ul>
        <p className="text-xs leading-relaxed text-stone-600">{session.note}</p>
      </section>

      {blocked ? (
        <p className="border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          You need at least {SNATCH_STAKE_T}T remaining and must not be dead to
          enter Time Snatch.
        </p>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onQueue()}
            className="w-full border border-life/40 bg-life/10 px-4 py-3 text-sm font-medium text-life transition hover:bg-life/20 disabled:opacity-50"
          >
            {busy ? "Matching…" : "Open queue"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCreate(session.mode === "mock")}
            className="w-full border border-white/15 px-4 py-3 text-sm text-stone-300 transition hover:border-life/40 hover:text-life disabled:opacity-50"
          >
            Create match
            {session.mode === "mock" ? " (bot opponent)" : ""}
          </button>

          <div className="flex gap-2 pt-2">
            <input
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Room code"
              maxLength={8}
              className="min-w-0 flex-1 border border-white/10 bg-ink-950/80 px-3 py-3 font-mono text-sm uppercase tracking-widest text-stone-200 placeholder:text-stone-600 focus:border-life/40 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void onJoin()}
              className="shrink-0 border border-white/15 px-4 py-3 text-sm text-stone-300 transition hover:border-life/40 hover:text-life disabled:opacity-50"
            >
              Join
            </button>
          </div>
        </div>
      )}

      {flash && (
        <p className="text-center text-sm text-red-400" role="alert">
          {flash}
        </p>
      )}
    </div>
  );
}

export default SnatchLobby;
