-- Opaque session tokens. Rankings still show player ids; those ids cannot
-- be replayed as cookies.

create table if not exists player_sessions (
  id text primary key,
  player_id text not null references players(id),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists player_sessions_player_idx on player_sessions (player_id);
