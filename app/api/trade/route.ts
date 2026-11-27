/**
 * POST /api/trade — buy or sell an asset for remaining_time_t.
 *
 * Live: calls Postgres buy_asset / sell_asset (sql/05_trade_assets.sql).
 * Mock (no Supabase env): applies pure TS math from tradeAssets.ts against
 * the client-supplied snapshot (stateless — no durable mock ledger).
 */

import { NextRequest, NextResponse } from "next/server";
import type { TradeRequestBody, TradeResponse } from "@/lib/marketApi";
import {
  applyBuy,
  applySell,
  ASSET_IDS,
  isAssetId,
  type AssetId,
  type TradeState,
} from "@/lib/tradeAssets";
import {
  createUserClient,
  resolveAccessToken,
  supabaseEnvPresent,
} from "@/lib/supabaseServer";
import { executeTrade } from "@/lib/world/engine";
import {
  respond,
  sharedWorldActive,
  withSharedPlayer,
} from "@/lib/world/request";

export type { TradeRequestBody, TradeResponse };

const NOTE =
  "Live mode uses buy_asset / sell_asset RPCs atomically. Mock mode is in-process only.";

function holdingsList(
  holdings: Record<AssetId, number>
): { assetId: AssetId; amount: number }[] {
  return ASSET_IDS.map((assetId) => ({
    assetId,
    amount: holdings[assetId] ?? 0,
  }));
}

function mockTrade(body: TradeRequestBody): NextResponse {
  if (!body.mockState) {
    return NextResponse.json(
      { error: "mockState required when Supabase env is unset" },
      { status: 400 }
    );
  }
  if (!isAssetId(body.assetId)) {
    return NextResponse.json({ error: "invalid assetId" }, { status: 400 });
  }
  if (!(body.amount > 0) || !Number.isFinite(body.amount)) {
    return NextResponse.json({ error: "amount must be > 0" }, { status: 400 });
  }

  const holdings = Object.fromEntries(
    ASSET_IDS.map((id) => [id, Number(body.mockState!.holdings[id] ?? 0)])
  ) as Record<AssetId, number>;

  const state: TradeState = {
    remainingTimeT: Math.max(0, Math.floor(body.mockState.remainingTimeT)),
    isDead: Boolean(body.mockState.isDead),
    holdings,
  };

  try {
    const result =
      body.side === "buy"
        ? applyBuy(
            state,
            body.assetId,
            body.amount,
            Number(body.mockState.priceInT)
          )
        : applySell(
            state,
            body.assetId,
            body.amount,
            Number(body.mockState.priceInT)
          );

    const res: TradeResponse = {
      mode: "mock",
      remainingTimeT: result.remainingTimeT,
      isDead: result.isDead,
      assetId: result.assetId,
      amount: result.amount,
      priceInT: result.priceInT,
      deltaT: result.deltaT,
      holdings: holdingsList(result.holdings),
      note: NOTE,
    };
    return NextResponse.json(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : "trade failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

async function liveTrade(
  req: NextRequest,
  body: TradeRequestBody
): Promise<NextResponse> {
  if (!isAssetId(body.assetId)) {
    return NextResponse.json({ error: "invalid assetId" }, { status: 400 });
  }
  if (!(body.amount > 0) || !Number.isFinite(body.amount)) {
    return NextResponse.json({ error: "amount must be > 0" }, { status: 400 });
  }
  if (body.side !== "buy" && body.side !== "sell") {
    return NextResponse.json({ error: "side must be buy or sell" }, { status: 400 });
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

  const rpcName = body.side === "buy" ? "buy_asset" : "sell_asset";

  // Identity from auth.uid() inside the RPC — call with the user JWT.
  const { data: rpcData, error: rpcError } = await userClient.rpc(rpcName, {
    p_asset_id: body.assetId,
    p_amount: body.amount,
  });

  if (rpcError) {
    return NextResponse.json({ error: rpcError.message }, { status: 400 });
  }

  const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
  if (!row) {
    return NextResponse.json({ error: "empty RPC result" }, { status: 500 });
  }

  const { data: holdingRows } = await userClient
    .from("user_assets")
    .select("asset_id, amount")
    .eq("user_id", user.id);

  const heldMap = new Map(
    (holdingRows ?? []).map((r) => [r.asset_id as string, Number(r.amount)])
  );

  const deltaT =
    body.side === "buy"
      ? -Number(row.cost_t)
      : Number(row.proceeds_t);

  const res: TradeResponse = {
    mode: "live",
    remainingTimeT: Number(row.remaining_time_t),
    isDead: Boolean(row.is_dead),
    assetId: body.assetId,
    amount: Number(row.amount),
    priceInT: Number(row.price_in_t),
    deltaT,
    holdings: ASSET_IDS.map((assetId) => ({
      assetId,
      amount: heldMap.get(assetId) ?? 0,
    })),
    note: NOTE,
  };

  return NextResponse.json(res);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: TradeRequestBody;
  try {
    body = (await req.json()) as TradeRequestBody;
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }

  if (sharedWorldActive()) {
    return withSharedPlayer(req, async ({ playerId, issued }) => {
      try {
        const result = await executeTrade(
          playerId,
          body.side,
          body.assetId,
          body.amount
        );
        const res: TradeResponse = {
          mode: "live",
          remainingTimeT: result.remainingTimeT,
          isDead: result.isDead,
          assetId: result.assetId,
          amount: result.amount,
          priceInT: result.priceInT,
          deltaT: result.deltaT,
          holdings: result.holdings,
          note: NOTE,
        };
        return respond(req, playerId, issued, res);
      } catch (err) {
        const message = err instanceof Error ? err.message : "trade failed";
        const status = message === "BUY_LIFE_FLOOR" ? 400 : 400;
        return respond(req, playerId, issued, { error: message }, { status });
      }
    });
  }

  if (!supabaseEnvPresent()) {
    return mockTrade(body);
  }
  return liveTrade(req, body);
}
