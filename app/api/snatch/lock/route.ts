/**
 * POST /api/snatch/lock — lock caller's stake (mock store or live RPC).
 * Body: { matchId: string }
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchMatchResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  getMockBalance,
  getMockMatch,
  lockBothMockStakes,
  lockMockStake,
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

type Body = { matchId?: string };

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
  const matchId = body.matchId?.trim();
  if (!matchId) {
    return NextResponse.json({ error: "matchId required" }, { status: 400 });
  }

  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ player, playerId, issued }) => {
      try {
        setMockBalance(
          playerId,
          Math.floor(player.remainingTimeT),
          player.isDead
        );
        const existing = getMockMatch(matchId);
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
        if (
          match.playerB &&
          match.isBotB &&
          !(match.stakeLockedA && match.stakeLockedB)
        ) {
          match = lockBothMockStakes(matchId);
        } else {
          match = lockMockStake(matchId, playerId);
        }
        await persistSnatchMatch(match.id);
        const synced = await syncPlayerBalanceFromStore(playerId);
        const seat = match.playerA === playerId ? "a" : "b";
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
          { error: err instanceof Error ? err.message : "lock failed" },
          { status: 400 }
        );
      }
    });
  }

  if (!supabaseEnvPresent()) {
    try {
      syncDemoBalanceFromClient(readMockLifeHeader(req.headers));
      const existing = getMockMatch(matchId);
      if (!existing) {
        return NextResponse.json({ error: "match not found" }, { status: 404 });
      }

      let match = existing;
      // If bot is seated and stakes incomplete, lock both for the demo host.
      if (
        match.playerB &&
        match.isBotB &&
        !(match.stakeLockedA && match.stakeLockedB)
      ) {
        match = lockBothMockStakes(matchId);
      } else {
        const userId =
          match.playerA === SNATCH_DEMO_USER_ID
            ? match.playerA
            : match.playerB === SNATCH_DEMO_USER_ID
              ? match.playerB
              : match.playerA;
        match = lockMockStake(matchId, userId);
      }

      const bal = getMockBalance(SNATCH_DEMO_USER_ID);
      const seat = match.playerA === SNATCH_DEMO_USER_ID ? "a" : "b";
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
        seat,
        userId: SNATCH_DEMO_USER_ID,
        remainingTimeT: bal.remainingTimeT,
        readyForArena: match.status === "active",
      } satisfies SnatchMatchResponse);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "lock failed" },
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

  const { data, error } = await userClient.rpc("lock_time_snatch_stake", {
    p_match_id: matchId,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "lock_time_snatch_stake failed" },
      { status: 400 }
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  const match = rowFromDb(row);
  const seat = match.playerA === user.id ? "a" : "b";

  const { data: profile } = await userClient
    .from("profiles")
    .select("remaining_time_t")
    .eq("id", user.id)
    .single();

  return NextResponse.json({
    mode: "live",
    match,
    seat,
    userId: user.id,
    remainingTimeT: Number(profile?.remaining_time_t ?? 0),
    readyForArena: match.status === "active",
  } satisfies SnatchMatchResponse);
}
