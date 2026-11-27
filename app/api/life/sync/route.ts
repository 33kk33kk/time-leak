/**
 * POST/GET /api/life/sync
 * Shared world: cookie player + drain.
 * Supabase: existing apply_life_drain RPC.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import type { LifeProfileOutput } from "@/lib/applyLifeDrain";
import { resetPlayerLife, revivePlayer } from "@/lib/world/engine";
import type { LifeReviveKind } from "@/lib/lifePersistence";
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
  reset?: boolean;
  revive?: LifeReviveKind;
  displayName?: string;
};

async function sharedHandle(req: NextRequest): Promise<NextResponse> {
  let body: SyncBody = {};
  if (req.method === "POST") {
    body = ((await req.json().catch(() => ({}))) as SyncBody) ?? {};
  }

  return withSharedPlayer(
    req,
    async ({ player, playerId, issued }) => {
      try {
        let next = player;
        if (req.method === "POST" && body.reset) {
          next = await resetPlayerLife(playerId);
        } else if (
          req.method === "POST" &&
          (body.revive === "pack" || body.revive === "ad")
        ) {
          next = await revivePlayer(playerId, body.revive);
        }
        return respond(
          req,
          playerId,
          issued,
          jsonLife(next, { mode: "live", playerId })
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : "sync failed";
        const status = message.endsWith("when dead") ? 409 : 400;
        return respond(req, playerId, issued, { error: message }, { status });
      }
    },
    { displayName: body.displayName }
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
