/**
 * GET /api/territory — shared map + factions.
 * POST /api/territory — mutation (first writer wins).
 */

import { NextRequest, NextResponse } from "next/server";
import { runTerritoryAction, territorySnapshot } from "@/lib/world/engine";
import type { TerritoryAction } from "@/lib/world/types";
import { respond, withSharedPlayer } from "@/lib/world/request";

export async function GET(req: NextRequest): Promise<NextResponse> {
  return withSharedPlayer(req, async ({ playerId, issued }) => {
    const snap = await territorySnapshot(playerId);
    return respond(req, playerId, issued, {
      mode: "live",
      ...snap,
    });
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const action = (await req.json().catch(() => null)) as TerritoryAction | null;
  if (!action || typeof action !== "object" || !("type" in action)) {
    return NextResponse.json({ error: "action required" }, { status: 400 });
  }
  if (action.type === "forceReset" || action.type === "advanceSeason") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return withSharedPlayer(req, async ({ playerId, issued }) => {
    try {
      const out = await runTerritoryAction(playerId, action);
      return respond(req, playerId, issued, {
        mode: "live",
        ...out,
      });
    } catch (err) {
      return respond(
        req,
        playerId,
        issued,
        { error: err instanceof Error ? err.message : "territory failed" },
        { status: 400 }
      );
    }
  });
}
