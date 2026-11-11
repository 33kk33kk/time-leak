-- TIME — Step 1 schema (Supabase / PostgreSQL)
-- Aligns with Supabase Auth via auth.users.
-- RLS is enabled below. Ranking / market batch writes use the service role
-- (see sql/03_cron_update_asset_rankings.sql and the update-asset-rankings
-- Edge Function) — those paths bypass RLS by design.
-- Life balance and holdings are RPC-only (SECURITY DEFINER); clients may not
-- write remaining_time_t / is_dead / last_calculated_at or user_assets.

-- profiles: one row per authenticated user
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  remaining_time_t bigint not null default 0
    check (remaining_time_t >= 0),
  last_calculated_at timestamptz,
  is_dead boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists profiles_is_dead_idx on public.profiles (is_dead)
  where is_dead = false;

-- market_prices: current life-second valuation for tradeable assets
create table if not exists public.market_prices (
  asset_id text primary key
    check (asset_id in (
      'STOCKS', 'AAPL', 'TSLA', 'NVDA', 'GOOGL', 'AMZN', 'META', 'MSFT',
      'CRYPTO', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'ADA', 'AVAX',
      'REAL_ESTATE', 'RE_TOKYO', 'RE_OSAKA', 'RE_OFFICE', 'RE_MALL', 'RE_LOGIS'
    )),
  price_in_t numeric not null
    check (price_in_t >= 0),
  updated_at timestamptz not null default now()
);

-- user_assets: holdings per user per asset
create table if not exists public.user_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  asset_id text not null
    check (asset_id in (
      'STOCKS', 'AAPL', 'TSLA', 'NVDA', 'GOOGL', 'AMZN', 'META', 'MSFT',
      'CRYPTO', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'ADA', 'AVAX',
      'REAL_ESTATE', 'RE_TOKYO', 'RE_OSAKA', 'RE_OFFICE', 'RE_MALL', 'RE_LOGIS'
    )),
  amount numeric not null default 0
    check (amount >= 0),
  unique (user_id, asset_id)
);

create index if not exists user_assets_user_id_idx on public.user_assets (user_id);

-- asset_rankings: leaderboard snapshot (rank is the primary key)
create table if not exists public.asset_rankings (
  rank int primary key check (rank >= 1),
  user_id uuid not null references public.profiles (id) on delete cascade,
  total_assets_t bigint not null default 0
    check (total_assets_t >= 0),
  rank_change int not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists asset_rankings_user_id_idx on public.asset_rankings (user_id);
create index if not exists asset_rankings_total_assets_t_idx on public.asset_rankings (total_assets_t desc);

-- Seed canonical market assets (idempotent)
insert into public.market_prices (asset_id, price_in_t, updated_at)
values
  ('STOCKS', 12.5, now()),
  ('AAPL', 18.4, now()),
  ('TSLA', 22.1, now()),
  ('NVDA', 31.7, now()),
  ('GOOGL', 16.8, now()),
  ('AMZN', 17.2, now()),
  ('META', 19.6, now()),
  ('MSFT', 21.3, now()),
  ('CRYPTO', 48.2, now()),
  ('BTC', 96.5, now()),
  ('ETH', 54.2, now()),
  ('SOL', 28.9, now()),
  ('DOGE', 3.4, now()),
  ('XRP', 8.7, now()),
  ('ADA', 6.2, now()),
  ('AVAX', 14.8, now()),
  ('REAL_ESTATE', 220, now()),
  ('RE_TOKYO', 186, now()),
  ('RE_OSAKA', 142, now()),
  ('RE_OFFICE', 168, now()),
  ('RE_MALL', 124, now()),
  ('RE_LOGIS', 158, now())
on conflict (asset_id) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.market_prices enable row level security;
alter table public.user_assets enable row level security;
alter table public.asset_rankings enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (auth.uid() = id);

-- Self-update allowed only for display_name (column privileges below).
drop policy if exists profiles_update_own on public.profiles;
drop policy if exists profiles_update_display_name on public.profiles;
create policy profiles_update_display_name on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Holdings: read own rows only. INSERT/UPDATE only via buy_asset / sell_asset.
drop policy if exists user_assets_select_own on public.user_assets;
create policy user_assets_select_own on public.user_assets
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists user_assets_insert_own on public.user_assets;
drop policy if exists user_assets_update_own on public.user_assets;

drop policy if exists market_prices_select_authenticated on public.market_prices;
create policy market_prices_select_authenticated on public.market_prices
  for select to authenticated
  using (true);

drop policy if exists asset_rankings_select_authenticated on public.asset_rankings;
create policy asset_rankings_select_authenticated on public.asset_rankings
  for select to authenticated
  using (true);

-- Column privileges: authenticated cannot touch life-balance columns or holdings writes.
revoke all on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

revoke all on table public.user_assets from authenticated;
grant select on table public.user_assets to authenticated;

revoke all on table public.market_prices from authenticated;
grant select on table public.market_prices to authenticated;

revoke all on table public.asset_rankings from authenticated;
grant select on table public.asset_rankings to authenticated;

-- Belt-and-suspenders: block authenticated/anon from mutating life columns even
-- if grants slip. SECURITY DEFINER RPCs run as function owner and may update.
create or replace function public.profiles_protect_life_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and (
       new.remaining_time_t is distinct from old.remaining_time_t
       or new.is_dead is distinct from old.is_dead
       or new.last_calculated_at is distinct from old.last_calculated_at
       or new.id is distinct from old.id
       or new.created_at is distinct from old.created_at
     )
     and current_user in ('authenticated', 'anon') then
    raise exception 'life balance fields are RPC-only'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_life_columns on public.profiles;
create trigger profiles_protect_life_columns
  before update on public.profiles
  for each row
  execute function public.profiles_protect_life_columns();

comment on table public.profiles is
  'Player profile. Authenticated may SELECT own row and UPDATE display_name only; life fields via SECURITY DEFINER RPCs.';
comment on table public.user_assets is
  'Holdings. Authenticated SELECT own rows only; mutations via buy_asset / sell_asset RPCs.';
comment on table public.asset_rankings is
  'Leaderboard snapshot. Readable by authenticated; rewritten only by service-role ranking batch.';
comment on table public.market_prices is
  'Asset prices. Readable by authenticated; updated only by service-role ranking batch.';
