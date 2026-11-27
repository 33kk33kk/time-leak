import { NextRequest, NextResponse } from "next/server";
import { supabaseEnvPresent } from "@/lib/supabaseServer";
import {
  type WorldPlayer,
  ensurePlayer,
  hydrateSnatchFromDb,
  withWorldLock,
} from "@/lib/world/engine";
import {
  attachSessionCookie,
  insertPlayerSession,
  jsonWithPlayer,
  resolveWorldSession,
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
  opts?: { displayName?: string }
): Promise<NextResponse> {
  return withWorldLock(async () => {
    const session = await resolveWorldSession(req);
    await hydrateSnatchFromDb();
    const player = await ensurePlayer(session.playerId, {
      displayName: opts?.displayName,
    });
    if (session.issued) {
      await insertPlayerSession(session.token, player.id);
    }
    const res = await fn({
      player,
      playerId: player.id,
      issued: session.issued,
    });
    return attachSessionCookie(req, res, session.token, session.issued);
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
