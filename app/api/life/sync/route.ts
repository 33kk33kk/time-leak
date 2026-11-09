/**
 * Next.js App Router Route Handler — POST/GET /api/life/sync
 *
 * Auth user → apply_life_drain() RPC (auth.uid()) → JSON for LifeTimer.
 * Life balance fields are RPC-only; clients cannot UPDATE them via RLS.
 *
 * Mock-safe: if Supabase env vars are absent, returns a deterministic demo payload.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import type { LifeProfileOutput } from "@/lib/applyLifeDrain";

export type LifeSyncResponse = {
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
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
      };
    }
  }

  throw new Error(
    rpcError?.message ??
      "apply_life_drain RPC unavailable — life balance cannot be updated via client writes"
  );
}

async function handle(req: NextRequest): Promise<NextResponse> {
  if (!envPresent()) {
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
    const life = await syncLifeForUser(userClient);
    return NextResponse.json(jsonLife(life));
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
