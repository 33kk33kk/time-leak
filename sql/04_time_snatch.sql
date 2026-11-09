-- TIME LEAK — Step 4: Time Snatch (タイム・スナッチ)
-- Compatible with docs/time-leak-step1/schema.sql profiles.remaining_time_t
-- Stake / settle RPCs lock rows with FOR UPDATE so concurrent drains cannot
-- double-spend T. Realtime command sync lives on client channels; these tables
-- persist match identity, stakes, and settlement.

-- ---------------------------------------------------------------------------
-- Matches
-- ---------------------------------------------------------------------------
create table if not exists public.time_snatch_matches (
  id uuid primary key default gen_random_uuid(),
  channel_name text not null unique,
  status text not null default 'waiting'
    check (status in (
      'waiting',   -- host created; waiting for opponent
      'staking',   -- both seated; stakes not yet locked
      'active',    -- stakes locked; 45s duel running
      'settled',   -- winner paid; stakes transferred
      'cancelled'  -- aborted before settle; stakes refunded if locked
    )),
  player_a uuid not null references public.profiles (id) on delete cascade,
  player_b uuid references public.profiles (id) on delete set null,
  stake_t bigint not null default 1800
    check (stake_t > 0),
  stake_locked_a boolean not null default false,
  stake_locked_b boolean not null default false,
  -- Match-local HP (not profiles.remaining_time_t). Deplete to 0 to win early.
  match_life_a int not null default 3
    check (match_life_a >= 0),
  match_life_b int not null default 3
    check (match_life_b >= 0),
  damage_dealt_a int not null default 0
    check (damage_dealt_a >= 0),
  damage_dealt_b int not null default 0
    check (damage_dealt_b >= 0),
  round_number int not null default 0
    check (round_number >= 0),
  started_at timestamptz,
  ends_at timestamptz,
  winner_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (player_b is null or player_a <> player_b)
);

create index if not exists time_snatch_matches_status_idx
  on public.time_snatch_matches (status);
create index if not exists time_snatch_matches_player_a_idx
  on public.time_snatch_matches (player_a);
create index if not exists time_snatch_matches_player_b_idx
  on public.time_snatch_matches (player_b);

-- ---------------------------------------------------------------------------
-- Rounds (command history; resolution can also be broadcast on the channel)
-- ---------------------------------------------------------------------------
create table if not exists public.time_snatch_rounds (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null
    references public.time_snatch_matches (id) on delete cascade,
  round_number int not null check (round_number >= 1),
  command_a text
    check (command_a is null or command_a in ('SNATCH', 'GUARD', 'CHARGE')),
  command_b text
    check (command_b is null or command_b in ('SNATCH', 'GUARD', 'CHARGE')),
  result text
    check (result is null or result in ('a_wins', 'b_wins', 'tie')),
  damage_to_a int not null default 0 check (damage_to_a >= 0),
  damage_to_b int not null default 0 check (damage_to_b >= 0),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (match_id, round_number)
);

create index if not exists time_snatch_rounds_match_id_idx
  on public.time_snatch_rounds (match_id);

-- ---------------------------------------------------------------------------
-- create_time_snatch_match — host opens a waiting room
-- ---------------------------------------------------------------------------
create or replace function public.create_time_snatch_match(
  p_player_id uuid,
  p_channel_name text default null
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.time_snatch_matches;
  v_channel text;
  v_remaining bigint;
  v_dead boolean;
begin
  select remaining_time_t, is_dead
    into v_remaining, v_dead
  from public.profiles
  where id = p_player_id
  for update;

  if not found then
    raise exception 'profile not found for user %', p_player_id
      using errcode = 'P0002';
  end if;

  if v_dead or v_remaining < 1800 then
    raise exception 'insufficient remaining_time_t to stake 1800 (have %)',
      coalesce(v_remaining, 0)
      using errcode = 'P0001';
  end if;

  v_channel := coalesce(
    nullif(trim(p_channel_name), ''),
    'time-snatch:' || gen_random_uuid()::text
  );

  insert into public.time_snatch_matches (
    channel_name, status, player_a, stake_t
  )
  values (v_channel, 'waiting', p_player_id, 1800)
  returning * into v_match;

  return v_match;
end;
$$;

comment on function public.create_time_snatch_match(uuid, text) is
  'Host creates a Time Snatch waiting room; requires ≥1800 remaining_time_t.';

-- ---------------------------------------------------------------------------
-- join_time_snatch_match — opponent seats; moves to staking
-- ---------------------------------------------------------------------------
create or replace function public.join_time_snatch_match(
  p_match_id uuid,
  p_player_id uuid
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.time_snatch_matches;
  v_remaining bigint;
  v_dead boolean;
begin
  select * into v_match
  from public.time_snatch_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  if v_match.status <> 'waiting' or v_match.player_b is not null then
    raise exception 'match % is not joinable (status=%)',
      p_match_id, v_match.status
      using errcode = 'P0001';
  end if;

  if v_match.player_a = p_player_id then
    raise exception 'host cannot join as opponent' using errcode = 'P0001';
  end if;

  select remaining_time_t, is_dead
    into v_remaining, v_dead
  from public.profiles
  where id = p_player_id
  for update;

  if not found then
    raise exception 'profile not found for user %', p_player_id
      using errcode = 'P0002';
  end if;

  if v_dead or v_remaining < 1800 then
    raise exception 'insufficient remaining_time_t to stake 1800 (have %)',
      coalesce(v_remaining, 0)
      using errcode = 'P0001';
  end if;

  update public.time_snatch_matches
  set player_b = p_player_id,
      status = 'staking'
  where id = p_match_id
  returning * into v_match;

  return v_match;
end;
$$;

comment on function public.join_time_snatch_match(uuid, uuid) is
  'Seat player_b on a waiting match; status → staking.';

-- ---------------------------------------------------------------------------
-- lock_time_snatch_stake — deduct 1800T from caller into the match pot
-- When both locked → status active, start 45s timer.
-- ---------------------------------------------------------------------------
create or replace function public.lock_time_snatch_stake(
  p_match_id uuid,
  p_player_id uuid
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.time_snatch_matches;
  v_remaining bigint;
  v_dead boolean;
  v_is_a boolean;
  v_is_b boolean;
  v_now timestamptz := now();
begin
  select * into v_match
  from public.time_snatch_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  if v_match.status not in ('staking', 'active') then
    raise exception 'match % cannot lock stakes (status=%)',
      p_match_id, v_match.status
      using errcode = 'P0001';
  end if;

  v_is_a := v_match.player_a = p_player_id;
  v_is_b := v_match.player_b = p_player_id;

  if not v_is_a and not v_is_b then
    raise exception 'user % is not a player in match %',
      p_player_id, p_match_id
      using errcode = 'P0001';
  end if;

  if (v_is_a and v_match.stake_locked_a)
     or (v_is_b and v_match.stake_locked_b) then
    return v_match; -- idempotent
  end if;

  select remaining_time_t, is_dead
    into v_remaining, v_dead
  from public.profiles
  where id = p_player_id
  for update;

  if not found then
    raise exception 'profile not found for user %', p_player_id
      using errcode = 'P0002';
  end if;

  if v_dead or v_remaining < v_match.stake_t then
    raise exception 'insufficient remaining_time_t to lock stake % (have %)',
      v_match.stake_t, coalesce(v_remaining, 0)
      using errcode = 'P0001';
  end if;

  update public.profiles
  set remaining_time_t = remaining_time_t - v_match.stake_t,
      last_calculated_at = coalesce(last_calculated_at, v_now)
  where id = p_player_id;

  if v_is_a then
    update public.time_snatch_matches
    set stake_locked_a = true
    where id = p_match_id
    returning * into v_match;
  else
    update public.time_snatch_matches
    set stake_locked_b = true
    where id = p_match_id
    returning * into v_match;
  end if;

  -- Both stakes in → start the duel clock (45 seconds).
  if v_match.stake_locked_a and v_match.stake_locked_b
     and v_match.status = 'staking' then
    update public.time_snatch_matches
    set status = 'active',
        started_at = v_now,
        ends_at = v_now + interval '45 seconds',
        round_number = 1
    where id = p_match_id
    returning * into v_match;

    insert into public.time_snatch_rounds (match_id, round_number)
    values (p_match_id, 1);
  end if;

  return v_match;
end;
$$;

comment on function public.lock_time_snatch_stake(uuid, uuid) is
  'Deduct stake_t from profiles.remaining_time_t; when both locked, start 45s duel.';

-- ---------------------------------------------------------------------------
-- settle_time_snatch_match — pay pot (2 × stake) to winner; refund on cancel
-- ---------------------------------------------------------------------------
create or replace function public.settle_time_snatch_match(
  p_match_id uuid,
  p_winner_id uuid default null
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.time_snatch_matches;
  v_winner uuid;
  v_pot bigint;
  v_now timestamptz := now();
begin
  select * into v_match
  from public.time_snatch_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  if v_match.status = 'settled' then
    return v_match; -- idempotent
  end if;

  if v_match.status = 'cancelled' then
    -- Refund any locked stakes to the players who paid.
    if v_match.stake_locked_a then
      update public.profiles
      set remaining_time_t = remaining_time_t + v_match.stake_t,
          is_dead = false,
          last_calculated_at = coalesce(last_calculated_at, v_now)
      where id = v_match.player_a;
    end if;
    if v_match.stake_locked_b and v_match.player_b is not null then
      update public.profiles
      set remaining_time_t = remaining_time_t + v_match.stake_t,
          is_dead = false,
          last_calculated_at = coalesce(last_calculated_at, v_now)
      where id = v_match.player_b;
    end if;

    update public.time_snatch_matches
    set stake_locked_a = false,
        stake_locked_b = false
    where id = p_match_id
    returning * into v_match;

    return v_match;
  end if;

  if v_match.status <> 'active' then
    raise exception 'match % cannot settle (status=%)',
      p_match_id, v_match.status
      using errcode = 'P0001';
  end if;

  if not (v_match.stake_locked_a and v_match.stake_locked_b) then
    raise exception 'match % stakes incomplete' using errcode = 'P0001';
  end if;

  -- Explicit winner, else HP knockout, else damage race, else null (draw refund).
  v_winner := p_winner_id;

  if v_winner is null then
    if v_match.match_life_a <= 0 and v_match.match_life_b > 0 then
      v_winner := v_match.player_b;
    elsif v_match.match_life_b <= 0 and v_match.match_life_a > 0 then
      v_winner := v_match.player_a;
    elsif v_match.damage_dealt_a > v_match.damage_dealt_b then
      v_winner := v_match.player_a;
    elsif v_match.damage_dealt_b > v_match.damage_dealt_a then
      v_winner := v_match.player_b;
    else
      v_winner := null; -- true draw → refund both
    end if;
  end if;

  if v_winner is not null
     and v_winner <> v_match.player_a
     and v_winner is distinct from v_match.player_b then
    raise exception 'winner % is not a player in match %',
      v_winner, p_match_id
      using errcode = 'P0001';
  end if;

  v_pot := v_match.stake_t * 2;

  if v_winner is null then
    -- Draw: refund each locked stake.
    update public.profiles
    set remaining_time_t = remaining_time_t + v_match.stake_t,
        is_dead = false,
        last_calculated_at = coalesce(last_calculated_at, v_now)
    where id = v_match.player_a;

    update public.profiles
    set remaining_time_t = remaining_time_t + v_match.stake_t,
        is_dead = false,
        last_calculated_at = coalesce(last_calculated_at, v_now)
    where id = v_match.player_b;
  else
    -- Winner receives the full pot immediately.
    update public.profiles
    set remaining_time_t = remaining_time_t + v_pot,
        is_dead = false,
        last_calculated_at = coalesce(last_calculated_at, v_now)
    where id = v_winner;
  end if;

  update public.time_snatch_matches
  set status = 'settled',
      winner_id = v_winner,
      stake_locked_a = false,
      stake_locked_b = false
  where id = p_match_id
  returning * into v_match;

  return v_match;
end;
$$;

comment on function public.settle_time_snatch_match(uuid, uuid) is
  'Transfer pot (2×stake) to winner, or refund both on draw/cancel.';

-- ---------------------------------------------------------------------------
-- record_time_snatch_round — persist resolved commands + update match HP
-- ---------------------------------------------------------------------------
create or replace function public.record_time_snatch_round(
  p_match_id uuid,
  p_round_number int,
  p_command_a text,
  p_command_b text,
  p_result text,
  p_damage_to_a int,
  p_damage_to_b int
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.time_snatch_matches;
  v_now timestamptz := now();
begin
  select * into v_match
  from public.time_snatch_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  if v_match.status <> 'active' then
    raise exception 'match % is not active' using errcode = 'P0001';
  end if;

  insert into public.time_snatch_rounds (
    match_id, round_number, command_a, command_b,
    result, damage_to_a, damage_to_b, resolved_at
  )
  values (
    p_match_id, p_round_number, p_command_a, p_command_b,
    p_result, p_damage_to_a, p_damage_to_b, v_now
  )
  on conflict (match_id, round_number) do update
  set command_a = excluded.command_a,
      command_b = excluded.command_b,
      result = excluded.result,
      damage_to_a = excluded.damage_to_a,
      damage_to_b = excluded.damage_to_b,
      resolved_at = excluded.resolved_at;

  update public.time_snatch_matches
  set match_life_a = greatest(0, match_life_a - p_damage_to_a),
      match_life_b = greatest(0, match_life_b - p_damage_to_b),
      damage_dealt_a = damage_dealt_a + p_damage_to_b,
      damage_dealt_b = damage_dealt_b + p_damage_to_a,
      round_number = p_round_number
  where id = p_match_id
  returning * into v_match;

  return v_match;
end;
$$;

comment on function public.record_time_snatch_round(uuid, int, text, text, text, int, int) is
  'Persist a resolved round and apply damage to match-local HP.';

-- RLS stubs — enable and add policies before production
-- alter table public.time_snatch_matches enable row level security;
-- alter table public.time_snatch_rounds enable row level security;
-- grant execute on function public.create_time_snatch_match(uuid, text) to authenticated;
-- grant execute on function public.join_time_snatch_match(uuid, uuid) to authenticated;
-- grant execute on function public.lock_time_snatch_stake(uuid, uuid) to authenticated;
-- grant execute on function public.settle_time_snatch_match(uuid, uuid) to authenticated;
-- grant execute on function public.record_time_snatch_round(uuid, int, text, text, text, int, int) to authenticated;
