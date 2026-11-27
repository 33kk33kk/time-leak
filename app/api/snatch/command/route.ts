/**
 * POST /api/snatch/command — lock a bank commit for the open round.
 * Body: { matchId: string; commit: number }
 * Mock: bot auto-commits; simultaneous resolve when both locked.
 */

import { NextRequest, NextResponse } from "next/server";
import type { SnatchCommandResponse } from "@/lib/snatchApi";
import { SNATCH_DEMO_USER_ID } from "@/lib/snatchApi";
import {
  getMockMatch,
  submitMockCommit,
  toSnatchMatchRow,
} from "@/lib/mockSnatchStore";
import {
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import { persistSnatchMatch } from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";

type Body = {
  matchId?: string;
  commit?: number;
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
    winsA: Number(row.wins_a ?? row.match_life_a ?? 0),
    winsB: Number(row.wins_b ?? row.match_life_b ?? 0),
    bankA: Number(row.bank_a ?? row.damage_dealt_a ?? 100),
    bankB: Number(row.bank_b ?? row.damage_dealt_b ?? 100),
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
  const commit = Number(body.commit);
  if (!matchId) {
    return NextResponse.json({ error: "matchId required" }, { status: 400 });
  }
  // 0 is legal when the hand bank is empty (auto-forfeit). Store rejects
  // commit < 1 only when the bank still has points.
  if (!Number.isFinite(commit) || commit < 0) {
    return NextResponse.json({ error: "invalid commit" }, { status: 400 });
  }

  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ playerId, issued }) => {
      try {
        const { match, revealed } = submitMockCommit(matchId, playerId, commit);
        await persistSnatchMatch(match.id);
        return respond(req, playerId, issued, {
          mode: "live",
          match: toSnatchMatchRow(match),
          revealed: revealed ?? undefined,
        } satisfies SnatchCommandResponse);
      } catch (err) {
        return respond(
          req,
          playerId,
          issued,
          { error: err instanceof Error ? err.message : "commit failed" },
          { status: 400 }
        );
      }
    });
  }

  if (!supabaseEnvPresent()) {
    try {
      const { match, revealed } = submitMockCommit(
        matchId,
        SNATCH_DEMO_USER_ID,
        commit
      );
      return NextResponse.json({
        mode: "mock",
        match: toSnatchMatchRow(match),
        revealed: revealed ?? undefined,
      } satisfies SnatchCommandResponse);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "commit failed" },
        { status: 400 }
      );
    }
  }

  // Live SQL still on legacy RPS — commit duel is mock-first.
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

  void rowFromDb;
  return NextResponse.json(
    {
      error:
        "Commit duel is mock-ready; live RPC migration pending. Use mock mode.",
    },
    { status: 501 }
  );
}

export async function GET(req: NextRequest) {
  const matchId = req.nextUrl.searchParams.get("matchId");
  if (!matchId) {
    return NextResponse.json({ error: "matchId required" }, { status: 400 });
  }
  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ playerId, issued }) => {
      const match = getMockMatch(matchId);
      if (!match) {
        return respond(
          req,
          playerId,
          issued,
          { error: "match not found" },
          { status: 404 }
        );
      }
      return respond(req, playerId, issued, {
        mode: "live",
        match: toSnatchMatchRow(match),
      });
    });
  }
  if (supabaseEnvPresent()) {
    return NextResponse.json({ error: "use POST" }, { status: 405 });
  }
  const match = getMockMatch(matchId);
  if (!match) {
    return NextResponse.json({ error: "match not found" }, { status: 404 });
  }
  return NextResponse.json({ mode: "mock", match: toSnatchMatchRow(match) });
}
