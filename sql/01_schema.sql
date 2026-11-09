-- TIME LEAK — Step 1 schema (Supabase / PostgreSQL)
-- Aligns with Supabase Auth via auth.users.
-- Enable RLS on all tables before production use.

-- profiles: one row per authenticated user
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  remaining_time_t bigint not null default 0
    check (remaining_time_t >= 0),
  last_calculated_at timestamptz,
  is_dead boolean not null default false,
  created_at timestamptz not null default now()
);

create index profiles_is_dead_idx on public.profiles (is_dead)
  where is_dead = false;

-- market_prices: current T valuation for tradeable asset classes
create table public.market_prices (
  asset_id text primary key
    check (asset_id in ('STOCKS', 'CRYPTO', 'REAL_ESTATE')),
  price_in_t numeric not null
    check (price_in_t >= 0),
  updated_at timestamptz not null default now()
);

-- user_assets: holdings per user per asset class
create table public.user_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  asset_id text not null
    check (asset_id in ('STOCKS', 'CRYPTO', 'REAL_ESTATE')),
  amount numeric not null default 0
    check (amount >= 0),
  unique (user_id, asset_id)
);

create index user_assets_user_id_idx on public.user_assets (user_id);

-- asset_rankings: leaderboard snapshot (rank is the primary key)
create table public.asset_rankings (
  rank int primary key check (rank >= 1),
  user_id uuid not null references public.profiles (id) on delete cascade,
  total_assets_t bigint not null default 0
    check (total_assets_t >= 0),
  rank_change int not null default 0,
  updated_at timestamptz not null default now()
);

create index asset_rankings_user_id_idx on public.asset_rankings (user_id);
create index asset_rankings_total_assets_t_idx on public.asset_rankings (total_assets_t desc);

-- Seed canonical market assets (idempotent)
insert into public.market_prices (asset_id, price_in_t, updated_at)
values
  ('STOCKS', 1, now()),
  ('CRYPTO', 1, now()),
  ('REAL_ESTATE', 1, now())
on conflict (asset_id) do nothing;

-- RLS stubs — enable and add policies before production
-- alter table public.profiles enable row level security;
-- alter table public.market_prices enable row level security;
-- alter table public.user_assets enable row level security;
-- alter table public.asset_rankings enable row level security;
--
-- Example (profiles: users read/update their own row):
-- create policy "profiles_select_own" on public.profiles
--   for select using (auth.uid() = id);
-- create policy "profiles_update_own" on public.profiles
--   for update using (auth.uid() = id);
