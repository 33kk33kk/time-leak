/**
 * GET /api/snatch/session — stake cost + eligibility (mock or live life).
 */

import { NextRequest, NextResponse } from "next/server";
import { SNATCH_STAKE_T, canAffordStake } from "@/lib/timeSnatchRules";
import type { SnatchSessionResponse } from "@/lib/snatchApi";
import { getMockBalance } from "@/lib/mockSnatchStore";
import {
  createServiceClient,
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";

const NOTE_MOCK =
  "Mock mode: no Supabase env — local matchmaking + bot opponent. Stakes mutate in-process life only.";
const NOTE_LIVE =
  "Live mode: create/join/queue call SQL RPCs; arena uses Realtime + lock/settle RPCs.";

function mockSession(): SnatchSessionResponse {
  const bal = getMockBalance();
  return {
    mode: "mock",
    remainingTimeT: bal.remainingTimeT,
    isDead: bal.isDead,
    canAffordStake: !bal.isDead && canAffordStake(bal.remainingTimeT),
    stakeT: SNATCH_STAKE_T,
    note: NOTE_MOCK,
  };
}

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

  const service = createServiceClient();
  const reader = service ?? userClient;
  await reader.rpc("apply_life_drain", { p_user_id: user.id });

  const { data: profile, error } = await reader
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

  return NextResponse.json({
    mode: "live",
    remainingTimeT,
    isDead,
    canAffordStake: !isDead && canAffordStake(remainingTimeT),
    stakeT: SNATCH_STAKE_T,
    note: NOTE_LIVE,
  } satisfies SnatchSessionResponse);
}

export async function GET(req: NextRequest) {
  if (!supabaseEnvPresent()) {
    return NextResponse.json(mockSession());
  }
  return liveSession(req);
}
