/**
 * TIME LEAK — Edge Function: update-asset-rankings
 *
 * Invoked every 30 minutes (pg_cron / Supabase Cron → this function URL).
 *
 * Pipeline:
 * 1. Load market_prices; apply GBM to STOCKS + CRYPTO (REAL_ESTATE: gentle).
 * 2. Persist new prices.
 * 3. Load profiles + user_assets; compute total_assets_t per user.
 * 4. Compare to previous asset_rankings ranks → rank_change.
 * 5. Rewrite asset_rankings (delete all → insert new snapshot).
 *
 * Auth: require Authorization: Bearer <SERVICE_ROLE_KEY> (or cron secret).
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (never commit real values).
 *
 * Deploy:
 *   supabase functions deploy update-asset-rankings --no-verify-jwt
 * (JWT verify off so pg_net / cron can call with the service-role bearer.)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  applyGbmToPrices,
  GBM_PRESETS,
} from "../../../src/lib/gbm.ts";
import { computeRankings } from "../../../src/lib/computeRankings.ts";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type Json = Record<string, unknown>;

function jsonResponse(body: Json, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing env: ${name}`);
  return v;
}

/** Accept service-role bearer (cron / operator). */
function authorize(req: Request, serviceRoleKey: string): boolean {
  const header = req.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  return match[1] === serviceRoleKey;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST" && req.method !== "GET") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  try {
    const supabaseUrl = requireEnv("SUPABASE_URL");
    const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

    if (!authorize(req, serviceRoleKey)) {
      return jsonResponse({ error: "unauthorized" }, 401);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const now = new Date();

    // --- 1. Load + GBM-move market prices ---
    const { data: priceRows, error: priceErr } = await supabase
      .from("market_prices")
      .select("asset_id, price_in_t");
    if (priceErr) throw priceErr;

    const priceRecord: Record<string, number> = {};
    for (const row of priceRows ?? []) {
      priceRecord[row.asset_id as string] = Number(row.price_in_t);
    }

    // REAL_ESTATE uses GBM_PRESETS.REAL_ESTATE (gentle). Documented in lib/gbm.ts.
    const nextPrices = applyGbmToPrices(priceRecord, GBM_PRESETS);

    for (const [assetId, priceInT] of Object.entries(nextPrices)) {
      const { error: upErr } = await supabase
        .from("market_prices")
        .upsert({
          asset_id: assetId,
          price_in_t: priceInT,
          updated_at: now.toISOString(),
        });
      if (upErr) throw upErr;
    }

    // --- 2. Load profiles, holdings, previous ranks ---
    const [
      { data: profiles, error: profErr },
      { data: holdings, error: holdErr },
      { data: prevRanks, error: rankErr },
    ] = await Promise.all([
      supabase.from("profiles").select("id, remaining_time_t"),
      supabase.from("user_assets").select("user_id, asset_id, amount"),
      supabase.from("asset_rankings").select("user_id, rank"),
    ]);
    if (profErr) throw profErr;
    if (holdErr) throw holdErr;
    if (rankErr) throw rankErr;

    // Use current DB remaining_time_t (life drain already applied on access).
    // Batch does not call apply_life_drain — avoids stamping every idle user.
    const rankings = computeRankings({
      profiles: (profiles ?? []).map((p) => ({
        userId: p.id as string,
        remainingTimeT: Number(p.remaining_time_t),
      })),
      holdings: (holdings ?? []).map((h) => ({
        userId: h.user_id as string,
        assetId: h.asset_id as string,
        amount: Number(h.amount),
      })),
      prices: Object.entries(nextPrices).map(([assetId, priceInT]) => ({
        assetId,
        priceInT,
      })),
      previousRanks: (prevRanks ?? []).map((r) => ({
        userId: r.user_id as string,
        rank: Number(r.rank),
      })),
      now,
    });

    // --- 3. Rewrite asset_rankings ---
    // Full replace keeps rank PK contiguous 1..N.
    const { error: delErr } = await supabase
      .from("asset_rankings")
      .delete()
      .gte("rank", 1);
    if (delErr) throw delErr;

    if (rankings.length > 0) {
      const rows = rankings.map((r) => ({
        rank: r.rank,
        user_id: r.userId,
        total_assets_t: r.totalAssetsT,
        rank_change: r.rankChange,
        updated_at: r.updatedAt,
      }));
      // Chunk inserts to stay under PostgREST payload limits.
      const CHUNK = 500;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK);
        const { error: insErr } = await supabase
          .from("asset_rankings")
          .insert(slice);
        if (insErr) throw insErr;
      }
    }

    return jsonResponse({
      ok: true,
      updatedAt: now.toISOString(),
      prices: nextPrices,
      rankingCount: rankings.length,
      top: rankings.slice(0, 5).map((r) => ({
        rank: r.rank,
        userId: r.userId,
        totalAssetsT: r.totalAssetsT,
        rankChange: r.rankChange,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("update-asset-rankings failed:", message);
    return jsonResponse({ error: "internal_error", message }, 500);
  }
});
