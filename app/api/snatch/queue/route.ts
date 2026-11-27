/**
 * POST /api/snatch/queue — open queue: join a waiting room or create + match.
 * Mock: always pairs with a bot and locks stakes.
 * Live: join oldest waiting match, else create and return waiting.
 * Body (mock): { stakeT?: number }
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchMatchResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  armMockInsurance,
  fillWaitingMatchWithBot,
  getMockBalance,
  getMockMatch,
  queueMockMatch,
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
  syncMatchPlayers,
  syncPlayerBalanceFromStore,
} from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";
import { SNATCH_STAKE_T } from "@/lib/timeSnatchRules";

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
  const body = (await req.json().catch(() => ({}))) as {
    stakeT?: number;
    rating?: number;
    insuranceArmed?: boolean;
    fillBot?: boolean;
    matchId?: string;
  };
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
        setMockBalance(playerId, Math.floor(player.remainingTimeT), player.isDead);
        const serverRating = player.snatchRating;
        if (body.fillBot && body.matchId) {
          const waiting = getMockMatch(body.matchId);
          if (!waiting || waiting.playerA !== playerId) {
            return respond(
              req,
              playerId,
              issued,
              { error: "forbidden" },
              { status: 403 }
            );
          }
          const filled = fillWaitingMatchWithBot(body.matchId);
          await persistSnatchMatch(filled.id);
          await syncMatchPlayers(filled);
          const synced = await syncPlayerBalanceFromStore(playerId);
          const seat = filled.playerA === playerId ? "a" : "b";
          return respond(req, playerId, issued, {
            mode: "live",
            match: toSnatchMatchRow(filled),
            seat,
            userId: playerId,
            remainingTimeT: synced.remainingTimeT,
            readyForArena: filled.status === "active",
          } satisfies SnatchMatchResponse);
        }
        const queued = queueMockMatch(playerId, stakeT, { rating: serverRating });
        const match = queued.match;
        await persistSnatchMatch(match.id);
        const live = getMockMatch(match.id) ?? match;
        await syncMatchPlayers(live);
        const synced = await syncPlayerBalanceFromStore(playerId);
        return respond(req, playerId, issued, {
          mode: "live",
          match: toSnatchMatchRow(live),
          seat: queued.seat,
          userId: playerId,
          remainingTimeT: synced.remainingTimeT,
          readyForArena: live.status === "active",
        } satisfies SnatchMatchResponse);
      } catch (err) {
        return respond(
          req,
          playerId,
          issued,
          { error: err instanceof Error ? err.message : "queue failed" },
          { status: 400 }
        );
      }
    });
  }

  if (!supabaseEnvPresent()) {
    try {
      syncDemoBalanceFromClient(readMockLifeHeader(req.headers));
      const queued = queueMockMatch(SNATCH_DEMO_USER_ID, stakeT, { rating });
      const match = insuranceArmed
        ? armMockInsurance(queued.match.id, SNATCH_DEMO_USER_ID, true)
        : queued.match;
      const seat = queued.seat;
      const bal = getMockBalance(SNATCH_DEMO_USER_ID);
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
        seat,
        userId: SNATCH_DEMO_USER_ID,
        remainingTimeT: bal.remainingTimeT,
        readyForArena: match.status === "active",
        note: "Open queue matched you with a mock opponent; stakes locked.",
      } satisfies SnatchMatchResponse);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "queue failed" },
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

  const { data: waitingRows } = await userClient
    .from("time_snatch_matches")
    .select("*")
    .eq("status", "waiting")
    .is("player_b", null)
    .neq("player_a", user.id)
    .order("created_at", { ascending: true })
    .limit(1);

  const waiting = waitingRows?.[0] as Record<string, unknown> | undefined;

  if (waiting) {
    const { data, error } = await userClient.rpc("join_time_snatch_match", {
      p_match_id: waiting.id,
    });
    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? "join failed" },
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
      note: "Queued into an open room — lock stake to start.",
    } satisfies SnatchMatchResponse);
  }

  const { data, error } = await userClient.rpc("create_time_snatch_match", {
    p_channel_name: null,
  });
  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "create failed" },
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
    note: "No open rooms — you host. Share room code or wait for queue.",
  } satisfies SnatchMatchResponse);
}
