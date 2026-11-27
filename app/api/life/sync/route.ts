/**
 * POST/GET /api/life/sync
 * Shared world: cookie player + drain.
 * Supabase: existing apply_life_drain RPC.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import type { LifeProfileOutput } from "@/lib/applyLifeDrain";
import {
  applyLifeDelta,
  resetPlayerLife,
  revivePlayer,
} from "@/lib/world/engine";
import { readMockLifeHeader } from "@/lib/mockLifeHeader";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";

export type LifeSyncResponse = {
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  mode: "mock" | "live";
  playerId?: string;
};

function jsonLife(
  out: LifeProfileOutput | Omit<LifeSyncResponse, "mode">,
  extra: Partial<LifeSyncResponse> = {}
): LifeSyncResponse {
  return {
    remainingTimeT: out.remainingTimeT,
    isDead: out.isDead,
    lastCalculatedAt: out.lastCalculatedAt,
    mode: extra.mode ?? "live",
    playerId: extra.playerId,
  };
}

function envPresent(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

function createUserClient(accessToken: string): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    }
  );
}

async function resolveAccessToken(req: NextRequest): Promise<string | null> {
  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim() || null;
  }
  return null;
}

async function syncLifeForUser(
  userClient: SupabaseClient
): Promise<LifeSyncResponse> {
  const { data: rpcData, error: rpcError } = await userClient.rpc(
    "apply_life_drain"
  );

  if (!rpcError && rpcData != null) {
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (row) {
      return {
        remainingTimeT: Number(row.remaining_time_t),
        isDead: Boolean(row.is_dead),
        lastCalculatedAt: new Date(row.last_calculated_at).toISOString(),
        mode: "live",
      };
    }
  }

  throw new Error(
    rpcError?.message ??
      "apply_life_drain RPC unavailable — life balance cannot be updated via client writes"
  );
}

type SyncBody = {
  deltaT?: number;
  reset?: boolean;
  reviveSeconds?: number;
  displayName?: string;
  seedRemainingTimeT?: number;
};

async function sharedHandle(req: NextRequest): Promise<NextResponse> {
  let body: SyncBody = {};
  if (req.method === "POST") {
    body = ((await req.json().catch(() => ({}))) as SyncBody) ?? {};
  }
  const seed =
    typeof body.seedRemainingTimeT === "number"
      ? body.seedRemainingTimeT
      : readMockLifeHeader(req.headers) ?? undefined;

  return withSharedPlayer(
    req,
    async ({ player, playerId, issued }) => {
      let next = player;
      if (body.reset) {
        next = await resetPlayerLife(playerId);
      } else if (
        body.reviveSeconds != null &&
        Number.isFinite(body.reviveSeconds)
      ) {
        next = await revivePlayer(playerId, Number(body.reviveSeconds));
      } else if (body.deltaT != null && Number.isFinite(body.deltaT)) {
        next = await applyLifeDelta(playerId, Number(body.deltaT));
      }
      return respond(
        req,
        playerId,
        issued,
        jsonLife(next, { mode: "live", playerId })
      );
    },
    { displayName: body.displayName, seedRemainingTimeT: seed }
  );
}

async function handle(req: NextRequest): Promise<NextResponse> {
  if (sharedWorldActive()) {
    return sharedHandle(req);
  }

  if (!envPresent()) {
    return NextResponse.json(
      jsonLife(
        {
          remainingTimeT: 86_400,
          isDead: false,
          lastCalculatedAt: new Date().toISOString(),
        },
        { mode: "mock" }
      )
    );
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

  try {
    const life = await syncLifeForUser(userClient);
    return NextResponse.json(jsonLife(life, { mode: "live", playerId: user.id }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "sync failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  return handle(req);
}
