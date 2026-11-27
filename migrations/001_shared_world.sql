-- Shared TIME world (hosted app Postgres / local PGlite).
-- Independent of Supabase Auth. Identity is a cookie-issued player id.

create table if not exists players (
  id text primary key,
  display_name text not null default '自分',
  remaining_time_t double precision not null default 86400
    check (remaining_time_t >= 0),
  last_calculated_at timestamptz not null default now(),
  is_dead boolean not null default false,
  holdings jsonb not null default '{}'::jsonb,
  snatch_rating integer not null default 1000,
  snatch_best_streak integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists world_kv (
  key text primary key,
  value jsonb not null,
  version integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists snatch_matches (
  id text primary key,
  room_code text not null unique,
  status text not null,
  player_a text not null,
  player_b text,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists snatch_matches_status_idx on snatch_matches (status);
create index if not exists players_assets_idx on players (is_dead, remaining_time_t desc);
