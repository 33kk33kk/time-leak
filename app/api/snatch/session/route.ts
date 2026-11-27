/**
 * GET /api/snatch/session — stake cost + eligibility (mock or live life).
 */

import { NextRequest, NextResponse } from "next/server";
import {
  autoStakeFromLife,
  canAffordStake,
} from "@/lib/timeSnatchRules";
import type { SnatchSessionResponse } from "@/lib/snatchApi";
import {
  getMockBalance,
  syncDemoBalanceFromClient,
} from "@/lib/mockSnatchStore";
import { readMockLifeHeader } from "@/lib/mockLifeHeader";
import {
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";

const NOTE_MOCK =
  "Mock mode: no Supabase env — local matchmaking + bot opponent. Stakes mutate in-process life only.";
const NOTE_LIVE =
  "Live mode: create/join/queue call SQL RPCs; arena uses Realtime + lock/settle RPCs.";

function mockSession(req: NextRequest): SnatchSessionResponse {
  syncDemoBalanceFromClient(readMockLifeHeader(req.headers));
  const bal = getMockBalance();
  const stakeT = autoStakeFromLife(bal.remainingTimeT);
  return {
    mode: "mock",
    remainingTimeT: bal.remainingTimeT,
    isDead: bal.isDead,
    canAffordStake: !bal.isDead && canAffordStake(bal.remainingTimeT, stakeT),
    stakeT,
    note: NOTE_MOCK,
  };
}

const NOTE_SHARED =
  "共有ワールド：他プレイヤーの待機室に入れます。相手がいなければボットと対戦します。";

async function liveSession(
  req: NextRequest
): Promise<NextResponse<SnatchSessionResponse | { error: string }>> {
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

  await userClient.rpc("apply_life_drain");

  const { data: profile, error } = await userClient
    .from("profiles")
    .select("remaining_time_t, is_dead")
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    return NextResponse.json(
      { error: error?.message ?? "profile not found" },
      { status: 500 }
    );
  }

  const remainingTimeT = Number(profile.remaining_time_t);
  const isDead = Boolean(profile.is_dead);
  const stakeT = autoStakeFromLife(remainingTimeT);

  return NextResponse.json({
    mode: "live",
    remainingTimeT,
    isDead,
    canAffordStake: !isDead && canAffordStake(remainingTimeT, stakeT),
    stakeT,
    note: NOTE_LIVE,
  } satisfies SnatchSessionResponse);
}

export async function GET(req: NextRequest) {
  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ player, playerId, issued }) => {
      const stakeT = autoStakeFromLife(player.remainingTimeT);
      return respond(req, playerId, issued, {
        mode: "live",
        remainingTimeT: player.remainingTimeT,
        isDead: player.isDead,
        canAffordStake:
          !player.isDead && canAffordStake(player.remainingTimeT, stakeT),
        stakeT,
        playerId,
        note: NOTE_SHARED,
      } satisfies SnatchSessionResponse);
    });
  }
  if (!supabaseEnvPresent()) {
    return NextResponse.json(mockSession(req));
  }
  return liveSession(req);
}
