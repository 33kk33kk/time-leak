/**
 * POST /api/snatch/create — host opens a waiting room (mock or live RPC).
 * Body: { simulateOpponent?: boolean, stakeT?: number }
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchMatchResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  armMockInsurance,
  createMockMatch,
  getMockBalance,
  lockBothMockStakes,
  setMockBalance,
  simulateMockOpponent,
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
import { SNATCH_STAKE_T } from "@/lib/timeSnatchRules";

type Body = {
  simulateOpponent?: boolean;
  stakeT?: number;
  rating?: number;
  /** Client already consumed inventory; arm loss-cover on this match. */
  insuranceArmed?: boolean;
};

function rowFromDb(row: Record<string, unknown>, roomCode?: string) {
  const id = String(row.id);
  return {
    id,
    roomCode: roomCode ?? id.replace(/-/g, "").slice(0, 6).toUpperCase(),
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
  const simulateOpponent = body.simulateOpponent !== false;
  const stakeT =
    typeof body.stakeT === "number" && Number.isFinite(body.stakeT)
      ? body.stakeT
      : SNATCH_STAKE_T;
  const rating =
    typeof body.rating === "number" && Number.isFinite(body.rating)
      ? body.rating
      : undefined;
  const insuranceArmed = body.insuranceArmed === true;

  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ player, playerId, issued }) => {
      try {
        setMockBalance(
          playerId,
          Math.floor(player.remainingTimeT),
          player.isDead
        );
        let match = createMockMatch(playerId, stakeT, { rating });
        if (simulateOpponent) {
          simulateMockOpponent(match.id);
          match = lockBothMockStakes(match.id);
        }
        if (insuranceArmed) {
          match = armMockInsurance(match.id, playerId, true);
        }
        await persistSnatchMatch(match.id);
        const synced = await syncPlayerBalanceFromStore(playerId);
        const readyForArena =
          match.status === "active" &&
          match.stakeLockedA &&
          match.stakeLockedB;
        return respond(req, playerId, issued, {
          mode: "live",
          match: toSnatchMatchRow(match),
          seat: "a",
          userId: playerId,
          remainingTimeT: synced.remainingTimeT,
          readyForArena,
        } satisfies SnatchMatchResponse);
      } catch (err) {
        return respond(
          req,
          playerId,
          issued,
          { error: err instanceof Error ? err.message : "create failed" },
          { status: 400 }
        );
      }
    });
  }

  if (!supabaseEnvPresent()) {
    try {
      syncDemoBalanceFromClient(readMockLifeHeader(req.headers));
      let match = createMockMatch(SNATCH_DEMO_USER_ID, stakeT, { rating });
      if (simulateOpponent) {
        simulateMockOpponent(match.id);
        match = lockBothMockStakes(match.id);
      }
      if (insuranceArmed) {
        match = armMockInsurance(match.id, SNATCH_DEMO_USER_ID, true);
      }
      const bal = getMockBalance(SNATCH_DEMO_USER_ID);
      const readyForArena =
        match.status === "active" &&
        match.stakeLockedA &&
        match.stakeLockedB;
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
        seat: "a",
        userId: SNATCH_DEMO_USER_ID,
        remainingTimeT: bal.remainingTimeT,
        readyForArena,
        note: simulateOpponent
          ? "Mock opponent seated + stakes locked."
          : "Waiting room open — share room code or simulate later.",
      } satisfies SnatchMatchResponse);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "create failed" },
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

  const { data, error } = await userClient.rpc("create_time_snatch_match", {
    p_channel_name: null,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "create_time_snatch_match failed" },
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
    seat: "a",
    userId: user.id,
    remainingTimeT: Number(profile?.remaining_time_t ?? 0),
    readyForArena: false,
    note: "Share the room code; opponent joins via /api/snatch/join.",
  } satisfies SnatchMatchResponse);
}
