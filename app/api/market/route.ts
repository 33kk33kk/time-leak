/**
 * GET /api/market — prices, holdings, remaining life T, top rankings.
 * Mock-safe: without Supabase env, returns seeded demo payload (client may tick prices).
 */

import { NextRequest, NextResponse } from "next/server";
import type { MarketResponse } from "@/lib/marketApi";
import {
  mockRankings,
  mockSeedPrices,
  mockSeedTradeState,
  type MarketPriceRow,
  type RankingRow,
} from "@/lib/mockMarket";
import { ASSET_IDS, type AssetId } from "@/lib/tradeAssets";
import {
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import { marketSnapshot } from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";

export type { MarketResponse };

const TRADE_NOTE =
  "Real trades require sql/05_trade_assets.sql RPCs (buy_asset / sell_asset). Mock mode applies the same math in-process only.";

function mockMarketResponse(): MarketResponse {
  const seed = mockSeedTradeState();
  const now = new Date().toISOString();
  return {
    mode: "mock",
    remainingTimeT: seed.remainingTimeT,
    isDead: seed.isDead,
    lastCalculatedAt: now,
    prices: mockSeedPrices(),
    holdings: ASSET_IDS.map((assetId) => ({
      assetId,
      amount: seed.holdings[assetId],
    })),
    rankings: mockRankings(),
    tradeNote: TRADE_NOTE,
  };
}

async function liveMarket(
  req: NextRequest
): Promise<NextResponse<MarketResponse | { error: string }>> {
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

  // Identity RPCs + RLS reads use the user JWT (auth.uid()).
  await userClient.rpc("apply_life_drain");

  const { data: profile, error: profileError } = await userClient
    .from("profiles")
    .select("remaining_time_t, is_dead, last_calculated_at")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) {
    return NextResponse.json(
      { error: profileError?.message ?? "profile not found" },
      { status: 500 }
    );
  }

  const { data: priceRows, error: priceError } = await userClient
    .from("market_prices")
    .select("asset_id, price_in_t, updated_at");

  if (priceError) {
    return NextResponse.json({ error: priceError.message }, { status: 500 });
  }

  const { data: holdingRows, error: holdingError } = await userClient
    .from("user_assets")
    .select("asset_id, amount")
    .eq("user_id", user.id);

  if (holdingError) {
    return NextResponse.json({ error: holdingError.message }, { status: 500 });
  }

  const { data: rankingRows, error: rankingError } = await userClient
    .from("asset_rankings")
    .select("rank, user_id, total_assets_t, rank_change")
    .order("rank", { ascending: true })
    .limit(10);

  if (rankingError) {
    return NextResponse.json({ error: rankingError.message }, { status: 500 });
  }

  const pricesById = new Map(
    (priceRows ?? []).map((r) => [r.asset_id as string, r])
  );

  const prices: MarketPriceRow[] = ASSET_IDS.map((assetId) => {
    const row = pricesById.get(assetId);
    return {
      assetId,
      priceInT: row ? Number(row.price_in_t) : 0,
      updatedAt: row
        ? new Date(row.updated_at as string).toISOString()
        : new Date().toISOString(),
    };
  });

  const heldMap = new Map(
    (holdingRows ?? []).map((r) => [r.asset_id as string, Number(r.amount)])
  );

  const rankings: RankingRow[] = (rankingRows ?? []).map((r) => ({
    rank: Number(r.rank),
    userId: String(r.user_id),
    displayName:
      String(r.user_id) === user.id
        ? "You"
        : `Player ${String(r.user_id).slice(0, 8)}`,
    totalAssetsT: Number(r.total_assets_t),
    rankChange: Number(r.rank_change),
  }));

  const body: MarketResponse = {
    mode: "live",
    remainingTimeT: Number(profile.remaining_time_t),
    isDead: Boolean(profile.is_dead),
    lastCalculatedAt: profile.last_calculated_at
      ? new Date(profile.last_calculated_at as string).toISOString()
      : new Date().toISOString(),
    prices,
    holdings: ASSET_IDS.map((assetId) => ({
      assetId,
      amount: heldMap.get(assetId) ?? 0,
    })),
    rankings: rankings.length > 0 ? rankings : mockRankings(),
    tradeNote: TRADE_NOTE,
  };

  return NextResponse.json(body);
}

async function sharedMarket(req: NextRequest): Promise<NextResponse> {
  return withSharedPlayer(req, async ({ playerId, issued }) => {
    const snap = await marketSnapshot(playerId);
    const body: MarketResponse = {
      mode: "live",
      remainingTimeT: snap.remainingTimeT,
      isDead: snap.isDead,
      lastCalculatedAt: snap.lastCalculatedAt,
      prices: snap.prices,
      holdings: snap.holdings,
      rankings: snap.rankings,
      snatchRankings: snap.snatchRankings,
      playerId: snap.playerId,
      displayName: snap.displayName,
      tradeNote: TRADE_NOTE,
    };
    return respond(req, playerId, issued, body);
  });
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (sharedWorldActive()) {
    return sharedMarket(req);
  }
  if (!supabaseEnvPresent()) {
    return NextResponse.json(mockMarketResponse());
  }
  return liveMarket(req);
}
