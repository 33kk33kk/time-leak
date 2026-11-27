/**
 * POST /api/snatch/join — seat as player B via room code or match id.
 * Body: { roomCode?: string; matchId?: string }
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchMatchResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  getMockBalance,
  getMockMatch,
  getMockMatchByRoom,
  joinMockMatch,
  lockBothMockStakes,
  setMockBalance,
  syncDemoBalanceFromClient,
  toSnatchMatchRow,
} from "@/lib/mockSnatchStore";
import { readMockLifeHeader } from "@/lib/mockLifeHeader";
import {
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import {
  persistSnatchMatch,
  syncPlayerBalanceFromStore,
} from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";

type Body = {
  roomCode?: string;
  matchId?: string;
};

function rowFromDb(row: Record<string, unknown>) {
  const id = String(row.id);
  return {
    id,
    roomCode: id.replace(/-/g, "").slice(0, 6).toUpperCase(),
    channelName: String(row.channel_name ?? channelNameForMatch(id)),
    status: row.status as SnatchMatchResponse["match"]["status"],
    playerA: String(row.player_a),
    playerB: (row.player_b as string | null) ?? null,
    stakeT: Number(row.stake_t ?? 1800),
    stakeLockedA: Boolean(row.stake_locked_a),
    stakeLockedB: Boolean(row.stake_locked_b),
    winsA: Number(row.wins_a ?? row.match_life_a ?? 0),
    winsB: Number(row.wins_b ?? row.match_life_b ?? 0),
    bankA: Number(row.bank_a ?? 100),
    bankB: Number(row.bank_b ?? 100),
    roundNumber: Number(row.round_number ?? 0),
    lastCommitA: null,
    lastCommitB: null,
    lastResult: null,
    startedAt: row.started_at ? String(row.started_at) : null,
    endsAt: row.ends_at ? String(row.ends_at) : null,
    winnerId: (row.winner_id as string | null) ?? null,
    pendingCommitA: false,
    pendingCommitB: false,
  };
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const key = (body.roomCode ?? body.matchId ?? "").trim();
  if (!key) {
    return NextResponse.json(
      { error: "roomCode or matchId required" },
      { status: 400 }
    );
  }

  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ player, playerId, issued }) => {
      try {
        setMockBalance(
          playerId,
          Math.floor(player.remainingTimeT),
          player.isDead
        );
        const existing =
          getMockMatchByRoom(key) ?? getMockMatch(key) ?? null;
        if (!existing) {
          return respond(
            req,
            playerId,
            issued,
            { error: "match not found" },
            { status: 404 }
          );
        }
        let match = existing;
        if (match.status === "waiting" && match.playerB == null) {
          joinMockMatch(match.id, playerId);
          match = lockBothMockStakes(match.id);
        } else if (
          match.playerA !== playerId &&
          match.playerB !== playerId
        ) {
          return respond(
            req,
            playerId,
            issued,
            { error: `match is not joinable (status=${match.status})` },
            { status: 400 }
          );
        }
        await persistSnatchMatch(match.id);
        const seat = match.playerA === playerId ? "a" : "b";
        const synced = await syncPlayerBalanceFromStore(playerId);
        return respond(req, playerId, issued, {
          mode: "live",
          match: toSnatchMatchRow(match),
          seat,
          userId: playerId,
          remainingTimeT: synced.remainingTimeT,
          readyForArena: match.status === "active",
        } satisfies SnatchMatchResponse);
      } catch (err) {
        return respond(
          req,
          playerId,
          issued,
          { error: err instanceof Error ? err.message : "join failed" },
          { status: 400 }
        );
      }
    });
  }

  if (!supabaseEnvPresent()) {
    try {
      syncDemoBalanceFromClient(readMockLifeHeader(req.headers));
      // In single-browser mock, joining your own room seats you as a second
      // local identity is awkward — treat join as "attach bot + lock" when
      // the room is still waiting and the caller is the demo host.
      const existing =
        getMockMatchByRoom(key) ?? getMockMatch(key) ?? null;
      if (!existing) {
        return NextResponse.json({ error: "match not found" }, { status: 404 });
      }

      let match = existing;
      if (match.status === "waiting" && match.playerB == null) {
        // Second local player: use a distinct mock joiner id.
        const joiner = "00000000-0000-4000-8000-0000000000j2";
        joinMockMatch(match.id, joiner);
        match = lockBothMockStakes(match.id);
        const bal = getMockBalance(joiner);
        return NextResponse.json({
          mode: "mock",
          match: toSnatchMatchRow(match),
          seat: "b",
          userId: joiner,
          remainingTimeT: bal.remainingTimeT,
          readyForArena: true,
          note: "Joined room; both stakes locked for mock duel.",
        } satisfies SnatchMatchResponse);
      }

      if (match.status === "active") {
        const seat =
          match.playerA === SNATCH_DEMO_USER_ID ? "a" : "b";
        const userId =
          seat === "a" ? match.playerA : (match.playerB ?? SNATCH_DEMO_USER_ID);
        const bal = getMockBalance(userId);
        return NextResponse.json({
          mode: "mock",
          match: toSnatchMatchRow(match),
          seat,
          userId,
          remainingTimeT: bal.remainingTimeT,
          readyForArena: true,
        } satisfies SnatchMatchResponse);
      }

      return NextResponse.json(
        { error: `match is not joinable (status=${match.status})` },
        { status: 400 }
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "join failed" },
        { status: 400 }
      );
    }
  }

  const token = await resolveAccessToken(req);
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const userClient = createUserClient(token);
  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Resolve room code → uuid when needed (waiting rooms are selectable via RLS).
  let matchId = body.matchId?.trim() ?? "";
  if (!matchId && body.roomCode) {
    const code = body.roomCode.trim().toUpperCase();
    const { data: rows, error: findErr } = await userClient
      .from("time_snatch_matches")
      .select("*")
      .eq("status", "waiting")
      .limit(50);
    if (findErr) {
      return NextResponse.json({ error: findErr.message }, { status: 500 });
    }
    const found = (rows ?? []).find(
      (r: { id: string }) =>
        String(r.id).replace(/-/g, "").slice(0, 6).toUpperCase() === code
    );
    if (!found) {
      return NextResponse.json({ error: "match not found" }, { status: 404 });
    }
    matchId = String(found.id);
  }

  const { data, error } = await userClient.rpc("join_time_snatch_match", {
    p_match_id: matchId,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "join_time_snatch_match failed" },
      { status: 400 }
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  const match = rowFromDb(row);

  const { data: profile } = await userClient
    .from("profiles")
    .select("remaining_time_t")
    .eq("id", user.id)
    .single();

  return NextResponse.json({
    mode: "live",
    match,
    seat: "b",
    userId: user.id,
    remainingTimeT: Number(profile?.remaining_time_t ?? 0),
    readyForArena: false,
    note: "Seated — lock stake from the lobby to start.",
  } satisfies SnatchMatchResponse);
}
