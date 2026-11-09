/**
 * POST /api/snatch/settle — pay pot / refund (mock store or live RPC).
 * Body: { matchId: string; winnerId?: string | null }
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchSettleResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  getMockBalance,
  settleMockMatch,
  toSnatchMatchRow,
} from "@/lib/mockSnatchStore";
import {
  createServiceClient,
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";
import { SNATCH_STAKE_T, type MatchOutcome } from "@/lib/timeSnatchRules";

type Body = {
  matchId?: string;
  winnerId?: string | null;
};

function rowFromDb(row: Record<string, unknown>) {
  const id = String(row.id);
  return {
    id,
    roomCode: id.replace(/-/g, "").slice(0, 6).toUpperCase(),
    channelName: String(row.channel_name ?? channelNameForMatch(id)),
    status: row.status as "settled",
    playerA: String(row.player_a),
    playerB: (row.player_b as string | null) ?? null,
    stakeT: Number(row.stake_t ?? 1800),
    stakeLockedA: Boolean(row.stake_locked_a),
    stakeLockedB: Boolean(row.stake_locked_b),
    matchLifeA: Number(row.match_life_a ?? 3),
    matchLifeB: Number(row.match_life_b ?? 3),
    damageDealtA: Number(row.damage_dealt_a ?? 0),
    damageDealtB: Number(row.damage_dealt_b ?? 0),
    roundNumber: Number(row.round_number ?? 0),
    startedAt: row.started_at ? String(row.started_at) : null,
    endsAt: row.ends_at ? String(row.ends_at) : null,
    winnerId: (row.winner_id as string | null) ?? null,
  };
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const matchId = body.matchId?.trim();
  if (!matchId) {
    return NextResponse.json({ error: "matchId required" }, { status: 400 });
  }

  if (!supabaseEnvPresent()) {
    try {
      const { match, outcome, deltaTFor } = settleMockMatch(
        matchId,
        body.winnerId ?? null
      );
      const bal = getMockBalance(SNATCH_DEMO_USER_ID);
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
        outcome,
        deltaT: deltaTFor(SNATCH_DEMO_USER_ID),
        remainingTimeT: bal.remainingTimeT,
      } satisfies SnatchSettleResponse);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "settle failed" },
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

  const service = createServiceClient();
  const rpc = service ?? userClient;
  const { data, error } = await rpc.rpc("settle_time_snatch_match", {
    p_match_id: matchId,
    p_winner_id: body.winnerId ?? null,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "settle_time_snatch_match failed" },
      { status: 400 }
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  const match = rowFromDb(row);
  const outcome: MatchOutcome =
    match.winnerId === match.playerA
      ? "a"
      : match.winnerId === match.playerB
        ? "b"
        : "draw";

  let deltaT = 0;
  if (outcome === "draw") deltaT = 0;
  else if (match.winnerId === user.id) deltaT = SNATCH_STAKE_T;
  else if (user.id === match.playerA || user.id === match.playerB) {
    deltaT = -SNATCH_STAKE_T;
  }

  const { data: profile } = await rpc
    .from("profiles")
    .select("remaining_time_t")
    .eq("id", user.id)
    .single();

  return NextResponse.json({
    mode: "live",
    match,
    outcome,
    deltaT,
    remainingTimeT: Number(profile?.remaining_time_t ?? 0),
  } satisfies SnatchSettleResponse);
}
