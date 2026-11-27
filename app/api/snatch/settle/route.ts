/**
 * POST /api/snatch/settle — pay pot / refund (mock store or live RPC).
 * Body: { matchId: string, lifeDeathUserId?: string }
 * Winner is derived from duel state, unless lifeDeathUserId forces a forfeit
 * (mid-match real-life death → survivor wins).
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchSettleResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  forceMockMatchLifeDeath,
  getMockBalance,
  settleMockMatch,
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
  syncMatchPlayers,
  syncPlayerBalanceFromStore,
} from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";
import { SNATCH_STAKE_T, type MatchOutcome } from "@/lib/timeSnatchRules";

type Body = {
  matchId?: string;
  /** When set, that seat forfeits — life hit 0 mid-match. */
  lifeDeathUserId?: string;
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
    return withSharedPlayer(req, async ({ playerId, issued }) => {
      try {
        const lifeDeathUserId = body.lifeDeathUserId?.trim() || null;
        if (lifeDeathUserId) {
          forceMockMatchLifeDeath(matchId, lifeDeathUserId);
        }
        const settled = settleMockMatch(matchId);
        await persistSnatchMatch(settled.match.id);
        await syncMatchPlayers(settled.match);
        const synced = await syncPlayerBalanceFromStore(playerId);
        const insuranceRefundT =
          playerId === settled.match.playerA
            ? settled.insuranceRefundAT
            : playerId === settled.match.playerB
              ? settled.insuranceRefundBT
              : 0;
        const endReason =
          settled.match.lifeDeathUserId || lifeDeathUserId
            ? ("life_death" as const)
            : undefined;
        return respond(req, playerId, issued, {
          mode: "live",
          match: toSnatchMatchRow(settled.match),
          outcome: settled.outcome,
          deltaT: settled.deltaTFor(playerId),
          remainingTimeT: synced.remainingTimeT,
          efficiency: settled.efficiency,
          multiplier: settled.multiplier,
          burned: settled.burned,
          baseVictory: settled.baseVictory,
          bankBonus: settled.bankBonus,
          bankKept: settled.bankKept,
          insuranceRefundT,
          endReason,
          lifeDeathUserId:
            settled.match.lifeDeathUserId || lifeDeathUserId || undefined,
        } satisfies SnatchSettleResponse);
      } catch (err) {
        return respond(
          req,
          playerId,
          issued,
          { error: err instanceof Error ? err.message : "settle failed" },
          { status: 400 }
        );
      }
    });
  }

  if (!supabaseEnvPresent()) {
    try {
      syncDemoBalanceFromClient(readMockLifeHeader(req.headers));
      const lifeDeathUserId = body.lifeDeathUserId?.trim() || null;
      if (lifeDeathUserId) {
        forceMockMatchLifeDeath(matchId, lifeDeathUserId);
      }
      const {
        match,
        outcome,
        deltaTFor,
        efficiency,
        multiplier,
        burned,
        baseVictory,
        bankBonus,
        bankKept,
        insuranceRefundAT,
        insuranceRefundBT,
      } = settleMockMatch(matchId);
      const bal = getMockBalance(SNATCH_DEMO_USER_ID);
      const insuranceRefundT =
        SNATCH_DEMO_USER_ID === match.playerA
          ? insuranceRefundAT
          : SNATCH_DEMO_USER_ID === match.playerB
            ? insuranceRefundBT
            : 0;
      const endReason =
        match.lifeDeathUserId || lifeDeathUserId
          ? ("life_death" as const)
          : undefined;
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
        outcome,
        deltaT: deltaTFor(SNATCH_DEMO_USER_ID),
        remainingTimeT: bal.remainingTimeT,
        efficiency,
        multiplier,
        burned,
        baseVictory,
        bankBonus,
        bankKept,
        insuranceRefundT,
        endReason,
        lifeDeathUserId:
          match.lifeDeathUserId || lifeDeathUserId || undefined,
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

  const { data, error } = await userClient.rpc("settle_time_snatch_match", {
    p_match_id: matchId,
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

  const { data: profile } = await userClient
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
