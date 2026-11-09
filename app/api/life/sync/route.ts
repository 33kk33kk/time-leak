/**
 * Next.js App Router Route Handler — POST/GET /api/life/sync
 *
 * Auth user → load (or RPC-drain) profile → write back → JSON for LifeTimer.
 * Prefer calling Postgres `apply_life_drain()` (uses auth.uid()) when available;
 * falls back to the pure TS helper + update when the RPC is missing.
 *
 * Mock-safe: if Supabase env vars are absent, returns a deterministic demo payload.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import {
  applyLifeDrain,
  type LifeProfileOutput,
} from "@/lib/applyLifeDrain";

export type LifeSyncResponse = {
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
};

type ProfileRow = {
  id: string;
  remaining_time_t: number;
  last_calculated_at: string | null;
  is_dead: boolean;
};

function jsonLife(out: LifeProfileOutput | LifeSyncResponse): LifeSyncResponse {
  return {
    remainingTimeT: out.remainingTimeT,
    isDead: out.isDead,
    lastCalculatedAt: out.lastCalculatedAt,
  };
}

function envPresent(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * User-scoped client (RLS applies). Use for auth.getUser() and for RPCs
 * granted to `authenticated` that read identity from auth.uid().
 */
function createUserClient(accessToken: string): SupabaseClient {
  // USER CLIENT — anon key + caller's JWT. Subject to RLS.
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

function mockSyncResponse(): LifeSyncResponse {
  const now = new Date();
  return {
    remainingTimeT: 86_400, // 24h demo life
    isDead: false,
    lastCalculatedAt: now.toISOString(),
  };
}

async function resolveAccessToken(req: NextRequest): Promise<string | null> {
  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim() || null;
  }
  // Cookie-based sessions (e.g. @supabase/ssr) would be resolved here.
  return null;
}

async function syncLifeForUser(
  userClient: SupabaseClient,
  userId: string
): Promise<LifeSyncResponse> {
  // Identity RPCs must run with the user JWT so auth.uid() is set.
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
      };
    }
  }

  // Fallback: pure TS drain + update (race-prone under concurrency;
  // use the SQL function in production). RLS limits this to the caller's row.
  const { data: profile, error: loadError } = await userClient
    .from("profiles")
    .select("id, remaining_time_t, last_calculated_at, is_dead")
    .eq("id", userId)
    .single<ProfileRow>();

  if (loadError || !profile) {
    throw new Error(loadError?.message ?? "profile not found");
  }

  const drained = applyLifeDrain(
    {
      remainingTimeT: Number(profile.remaining_time_t),
      lastCalculatedAt: profile.last_calculated_at,
      isDead: profile.is_dead,
    },
    new Date()
  );

  const { error: writeError } = await userClient
    .from("profiles")
    .update({
      remaining_time_t: drained.remainingTimeT,
      last_calculated_at: drained.lastCalculatedAt,
      is_dead: drained.isDead,
    })
    .eq("id", userId);

  if (writeError) {
    throw new Error(writeError.message);
  }

  return jsonLife(drained);
}

async function handle(req: NextRequest): Promise<NextResponse> {
  if (!envPresent()) {
    // Mock-safe path for local sketches without secrets.
    return NextResponse.json(mockSyncResponse());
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
    const life = await syncLifeForUser(userClient, user.id);
    return NextResponse.json(life);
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
