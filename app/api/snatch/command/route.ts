/**
 * POST /api/snatch/command — submit SNATCH/GUARD/CHARGE for the open round.
 * Body: { matchId: string; command: string }
 * Server resolves damage when both seats have commands (never trusts combat totals).
 */

import { NextRequest, NextResponse } from "next/server";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  getMockMatch,
  submitMockCommand,
  toSnatchMatchRow,
} from "@/lib/mockSnatchStore";
import {
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";
import { isSnatchCommand } from "@/lib/timeSnatchRules";

type Body = {
  matchId?: string;
  command?: string;
};

function rowFromDb(row: Record<string, unknown>) {
  const id = String(row.id);
  return {
    id,
    roomCode: id.replace(/-/g, "").slice(0, 6).toUpperCase(),
    channelName: String(row.channel_name ?? channelNameForMatch(id)),
    status: row.status as string,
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
  const command = body.command;
  if (!matchId) {
    return NextResponse.json({ error: "matchId required" }, { status: 400 });
  }
  if (!isSnatchCommand(command)) {
    return NextResponse.json({ error: "invalid command" }, { status: 400 });
  }

  if (!supabaseEnvPresent()) {
    try {
      const match = submitMockCommand(matchId, SNATCH_DEMO_USER_ID, command);
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "command failed" },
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

  const { data, error } = await userClient.rpc("submit_time_snatch_command", {
    p_match_id: matchId,
    p_command: command,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "submit_time_snatch_command failed" },
      { status: 400 }
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  return NextResponse.json({
    mode: "live",
    match: rowFromDb(row),
  });
}

/** Optional GET helper for mock debugging. */
export async function GET(req: NextRequest) {
  if (supabaseEnvPresent()) {
    return NextResponse.json({ error: "use POST" }, { status: 405 });
  }
  const matchId = req.nextUrl.searchParams.get("matchId");
  if (!matchId) {
    return NextResponse.json({ error: "matchId required" }, { status: 400 });
  }
  const match = getMockMatch(matchId);
  if (!match) {
    return NextResponse.json({ error: "match not found" }, { status: 404 });
  }
  return NextResponse.json({ mode: "mock", match: toSnatchMatchRow(match) });
}
