# TIME — Next.js MVP app

Lifespan-as-currency survival / investment game (repo slug `time-leak`). Brand/product title: **TIME**. **LifeTimer**, **Invest market**, and **Time Snatch matchmaking + arena** are wired. Mobile-first.

## Install & run

```bash
cp .env.example .env.local   # optional — without Supabase env, APIs return mock payloads
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Top tabs: **ホーム** `/` · **Time Snatch** `/snatch` · **投資** `/invest`. Language lives under Home → 設定 (JA default).

Repo: [https://github.com/33kk33kk/time-leak](https://github.com/33kk33kk/time-leak)

Production build:

```bash
npm run build && npm start
```

## Env

| Name | Where | Notes |
|------|--------|--------|
| `NEXT_PUBLIC_SUPABASE_URL` | Client + API | Optional. When set with the anon key, life / market / snatch matchmaking use existing Supabase RPCs |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + API | Optional. Required with the URL for the Supabase path |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | **Service-role-only** ranking / market batch (Edge Function + cron). Not used for player identity RPCs. |
| `DATABASE_URL` | Server only | Hosted app Postgres (publish-app). Unset locally → PGlite shared world |

No real secrets in the repo. **Do not guess live URLs.** Missing Supabase env → **shared world** (cookie player + Postgres/PGlite) so Life, Invest, Snatch, and factions sync across browsers.

### Auth & RLS (live Supabase)

- Player RPCs (`apply_life_drain`, `buy_asset` / `sell_asset`, Time Snatch create/join/lock/command/settle) take identity from **`auth.uid()`** — never from client-supplied user ids.
- Authenticated clients may **SELECT** own `profiles` / `user_assets` and **UPDATE `display_name` only**. Life fields (`remaining_time_t`, `is_dead`, `last_calculated_at`) and holdings writes are **SECURITY DEFINER RPC-only** (column grants + trigger).
- `submit_time_snatch_command` stores each seat’s command; the server resolves RPS and updates HP/damage. `settle_time_snatch_match` pays from that persisted state only — no client combat or winner payloads.
- RLS is enabled on `profiles`, `user_assets`, `market_prices`, `asset_rankings`, and snatch tables (see `sql/01_schema.sql` + `sql/04_time_snatch.sql`).
- **Service-role-only path:** `update-asset-rankings` Edge Function + `sql/03_cron_update_asset_rankings.sql` rewrite `market_prices` / `asset_rankings`.

## Mock vs live vs shared world

Default (no Supabase env) is the **shared world**: cookie `time_leak_pid`, PGlite locally, hosted Postgres when `DATABASE_URL` is set. Two browsers on the same app share life balances, market prices, rankings, Snatch rooms, and the faction map. Market prices tick on the server about every 30s; clients poll ~8s.

| Surface | Shared world (default) | Live Supabase (env + Bearer JWT) |
|---------|------------------------|----------------------------------|
| `POST /api/life/sync` | Drain cookie player | `apply_life_drain` → profile |
| `GET /api/market` | Shared prices + real rankings (NPC-padded) | `market_prices` + `user_assets` + top `asset_rankings` |
| `POST /api/trade` | Shared holdings + life | Postgres `buy_asset` / `sell_asset` RPCs |
| Invest UI ticks | Server 30s GBM; UI polls | Prices from DB / ranking Edge batch |
| `GET /api/snatch/session` | Cookie player life | Profile after drain |
| `POST /api/snatch/queue` | Human-first waiting room, then bot fill | Join oldest waiting or create |
| `POST /api/snatch/command` | Shared match store + poll | SQL still pending (501) |
| Factions / territory | `GET/POST /api/territory` (first writer wins) | Same shared-world tables |

**Real trades need the SQL RPCs.** The UI and `/api/trade` document that; mock mode only mirrors `src/lib/tradeAssets.ts` math in-process (not durable). Apply `sql/05_trade_assets.sql` before relying on live buys/sells.

**Live Time Snatch** needs `sql/04_time_snatch.sql` applied and a Bearer JWT. Mock snatch is fully playable without env: open queue / create, duel a bot, settle, return to lobby.

## Apply SQL (order)

Run against your Supabase/Postgres project in this order:

1. `sql/01_schema.sql` — profiles, market_prices, user_assets, asset_rankings
2. `sql/02_apply_life_drain.sql` — atomic life-drain RPC
3. `sql/03_cron_update_asset_rankings.sql` — pg_cron / pg_net stub (optional)
4. `sql/04_time_snatch.sql` — Time Snatch tables + stake/settle RPCs
5. `sql/05_trade_assets.sql` — `buy_asset` / `sell_asset` (check life, update holdings + `remaining_time_t` atomically)

## Layout

| Path | Role |
|------|------|
| `app/page.tsx` | Home — status hub, rankings entry, settings |
| `app/invest/page.tsx` | Invest — genre subtabs, PnL, dividends, charts |
| `app/snatch/page.tsx` | Time Snatch lobby → arena |
| `app/api/life/sync/route.ts` | Cookie/JWT drain → JSON for LifeTimer |
| `app/api/world/session/route.ts` | Shared-world cookie player + display name |
| `app/api/territory/route.ts` | Shared faction map GET/POST |
| `app/api/market/route.ts` | Prices, holdings, life T, rankings |
| `app/api/trade/route.ts` | Buy / sell (RPC or mock math) |
| `src/lib/world/` | Hosted Postgres / PGlite shared world |
| `app/api/snatch/session/route.ts` | Stake cost + eligibility |
| `app/api/snatch/create/route.ts` | Host waiting room |
| `app/api/snatch/join/route.ts` | Join by room code |
| `app/api/snatch/queue/route.ts` | Open queue matchmaking |
| `app/api/snatch/lock/route.ts` | Lock 1,800T stake |
| `app/api/snatch/command/route.ts` | Submit duel command (server RPS) |
| `app/api/snatch/settle/route.ts` | Pay pot / refund |
| `src/components/LifeTimer.tsx` | Countdown / TIME UP overlay |
| `src/components/LifeTimerGate.tsx` | Mount sync → LifeTimer |
| `src/components/InvestPanel.tsx` | Market, holdings, trade controls |
| `src/components/RankingsList.tsx` | Top of `asset_rankings` |
| `src/components/SnatchLobby.tsx` | Matchmaking + result flow |
| `src/components/TimeSnatchArena.tsx` | 45s duel UI (channel helpers) |
| `src/lib/timeSnatchRules.ts` | Stake, RPS, settle math |
| `src/lib/timeSnatchChannel.ts` | Realtime room + RPC wrappers |
| `src/lib/mockSnatchStore.ts` | In-memory mock matches |
| `src/lib/mockSnatchClient.ts` | Local channel bus + bot |
| `src/lib/tradeAssets.ts` | Pure buy/sell math (mirrors SQL) |
| `src/lib/mockMarket.ts` | Mock seed prices / rankings / tick |
| `src/lib/applyLifeDrain.ts` | Pure drain math |
| `src/lib/gbm.ts` / `computeRankings.ts` | Market + ranking pure libs |
| `supabase/functions/update-asset-rankings/` | 30-minute ranking Edge Function |

## Invest flow

1. Open `/invest` → `InvestPanel` loads `GET /api/market`.
2. Choose an index / named stock / crypto / real estate, enter amount, Buy (spend life) or Sell (gain life). Sparklines show recent mock price history.
3. Cost = `ceil(amount × price_in_t)`; proceeds = `floor(amount × price_in_t)`.
4. Live settlement locks the profile, drains life, checks balance/holdings, then updates `user_assets` + `remaining_time_t` in one RPC.

## Time Snatch flow

1. Open `/snatch` → `SnatchLobby` loads `GET /api/snatch/session` (stake **1,800T**, enough life, not dead).
2. **Open queue**, **Create match**, or **Join** with a room code.
3. Mock: queue/create seats a bot and locks both stakes → arena. Live: after both players join, each locks stake until status `active`.
4. Arena uses `TimeSnatchArena` + channel helpers (`SNATCH` / `GUARD` / `CHARGE`, 45s, 3 match lives).
5. On settle → result (won/lost life, shown as s/m/h/d) + return-to-lobby CTA.

## Sources

Integrated from:

- `docs/time-leak-step1` — schema + LifeTimer
- `docs/time-leak-step2` — life sync + applyLifeDrain
- `docs/time-leak-step3` — GBM / rankings / Edge Function / cron
- `docs/time-leak-step4` — Time Snatch SQL + arena channel helpers
