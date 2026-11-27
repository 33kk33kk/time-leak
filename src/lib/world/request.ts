import { NextRequest, NextResponse } from "next/server";
import { supabaseEnvPresent } from "@/lib/supabaseServer";
import {
  type WorldPlayer,
  ensurePlayer,
  hydrateSnatchFromDb,
  withWorldLock,
} from "@/lib/world/engine";
import {
  attachPlayerCookie,
  jsonWithPlayer,
  resolvePlayerId,
} from "@/lib/world/identity";

export function sharedWorldActive(): boolean {
  return !supabaseEnvPresent();
}

export async function withSharedPlayer(
  req: NextRequest,
  fn: (ctx: {
    player: WorldPlayer;
    playerId: string;
    issued: boolean;
  }) => Promise<NextResponse> | NextResponse,
  opts?: { displayName?: string; seedRemainingTimeT?: number }
): Promise<NextResponse> {
  return withWorldLock(async () => {
    const { playerId, issued } = resolvePlayerId(req);
    await hydrateSnatchFromDb();
    const player = await ensurePlayer(playerId, {
      displayName: opts?.displayName,
      seedRemainingTimeT: opts?.seedRemainingTimeT,
    });
    const res = await fn({ player, playerId, issued });
    return attachPlayerCookie(req, res, playerId, issued);
  });
}

export function respond<T>(
  req: NextRequest,
  playerId: string,
  issued: boolean,
  body: T,
  init?: { status?: number }
): NextResponse {
  return jsonWithPlayer(req, body, playerId, issued, init);
}
