/**
 * POST /api/world/session — cookie player + display name.
 * GET — current player snapshot (life, mode, id).
 */

import { NextRequest, NextResponse } from "next/server";
import { readMockLifeHeader } from "@/lib/mockLifeHeader";
import { setPlayerDisplayName, setPlayerSnatchStats } from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!sharedWorldActive()) {
    return NextResponse.json({
      mode: "live",
      backend: "supabase",
      note: "Supabase env present — player identity is the JWT.",
    });
  }
  return withSharedPlayer(req, async ({ player, playerId, issued }) =>
    respond(req, playerId, issued, {
      mode: "live",
      backend: "shared",
      playerId,
      displayName: player.displayName,
      remainingTimeT: player.remainingTimeT,
      isDead: player.isDead,
      lastCalculatedAt: player.lastCalculatedAt,
    })
  );
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!sharedWorldActive()) {
    return NextResponse.json({
      mode: "live",
      backend: "supabase",
    });
  }
  const body = (await req.json().catch(() => ({}))) as {
    displayName?: string;
    snatchRating?: number;
    bestStreak?: number;
    seedRemainingTimeT?: number;
  };
  const seed =
    typeof body.seedRemainingTimeT === "number"
      ? body.seedRemainingTimeT
      : readMockLifeHeader(req.headers) ?? undefined;

  return withSharedPlayer(
    req,
    async ({ playerId, issued }) => {
      let player = await setPlayerDisplayName(
        playerId,
        typeof body.displayName === "string" ? body.displayName : "自分"
      );
      if (body.snatchRating != null || body.bestStreak != null) {
        player = await setPlayerSnatchStats(playerId, {
          rating: body.snatchRating,
          bestStreak: body.bestStreak,
        });
      }
      return respond(req, playerId, issued, {
        mode: "live",
        backend: "shared",
        playerId,
        displayName: player.displayName,
        remainingTimeT: player.remainingTimeT,
        isDead: player.isDead,
        lastCalculatedAt: player.lastCalculatedAt,
      });
    },
    {
      displayName:
        typeof body.displayName === "string" ? body.displayName : undefined,
      seedRemainingTimeT: seed,
    }
  );
}
