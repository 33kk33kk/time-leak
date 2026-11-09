-- TIME LEAK — Step 4: Time Snatch (タイム・スナッチ)
-- Compatible with profiles.remaining_time_t.
-- Stake / settle RPCs lock rows with FOR UPDATE so concurrent drains cannot
-- double-spend T. Identity always comes from auth.uid() — never from client
-- user-id arguments. Winners are derived from persisted match state only.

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

-- Drop legacy overloads that trusted client-supplied user / winner / combat ids.
drop function if exists public.create_time_snatch_match(uuid, text);
drop function if exists public.join_time_snatch_match(uuid, uuid);
drop function if exists public.lock_time_snatch_stake(uuid, uuid);
drop function if exists public.settle_time_snatch_match(uuid, uuid);
drop function if exists public.settle_time_snatch_match(uuid);
drop function if exists public.sync_time_snatch_combat(uuid, int, int, int, int, int);
drop function if exists public.record_time_snatch_round(uuid, int, text, text, text, int, int);
drop function if exists public.submit_time_snatch_command(uuid, text);

-- ---------------------------------------------------------------------------
-- create_time_snatch_match — host opens a waiting room (caller = auth.uid())
-- ---------------------------------------------------------------------------
create or replace function public.create_time_snatch_match(
  p_channel_name text default null
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := auth.uid();
  v_match public.time_snatch_matches;
  v_channel text;
  v_remaining bigint;
  v_dead boolean;
begin
  if v_player_id is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select remaining_time_t, is_dead
    into v_remaining, v_dead
  from public.profiles
  where id = v_player_id
  for update;

  if not found then
    raise exception 'profile not found for user %', v_player_id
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
  values (v_channel, 'waiting', v_player_id, 1800)
  returning * into v_match;

  return v_match;
end;
$$;

comment on function public.create_time_snatch_match(text) is
  'Host (auth.uid()) creates a Time Snatch waiting room; requires ≥1800 remaining_time_t.';

-- ---------------------------------------------------------------------------
-- join_time_snatch_match — opponent seats; moves to staking
-- ---------------------------------------------------------------------------
create or replace function public.join_time_snatch_match(
  p_match_id uuid
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := auth.uid();
  v_match public.time_snatch_matches;
  v_remaining bigint;
  v_dead boolean;
begin
  if v_player_id is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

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

  if v_match.player_a = v_player_id then
    raise exception 'host cannot join as opponent' using errcode = 'P0001';
  end if;

  select remaining_time_t, is_dead
    into v_remaining, v_dead
  from public.profiles
  where id = v_player_id
  for update;

  if not found then
    raise exception 'profile not found for user %', v_player_id
      using errcode = 'P0002';
  end if;

  if v_dead or v_remaining < 1800 then
    raise exception 'insufficient remaining_time_t to stake 1800 (have %)',
      coalesce(v_remaining, 0)
      using errcode = 'P0001';
  end if;

  update public.time_snatch_matches
  set player_b = v_player_id,
      status = 'staking'
  where id = p_match_id
  returning * into v_match;

  return v_match;
end;
$$;

comment on function public.join_time_snatch_match(uuid) is
  'Seat auth.uid() as player_b on a waiting match; status → staking.';

-- ---------------------------------------------------------------------------
-- lock_time_snatch_stake — deduct stake from caller into the match pot
-- ---------------------------------------------------------------------------
create or replace function public.lock_time_snatch_stake(
  p_match_id uuid
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player_id uuid := auth.uid();
  v_match public.time_snatch_matches;
  v_remaining bigint;
  v_dead boolean;
  v_is_a boolean;
  v_is_b boolean;
  v_now timestamptz := now();
begin
  if v_player_id is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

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

  v_is_a := v_match.player_a = v_player_id;
  v_is_b := v_match.player_b = v_player_id;

  if not v_is_a and not v_is_b then
    raise exception 'user % is not a player in match %',
      v_player_id, p_match_id
      using errcode = 'P0001';
  end if;

  if (v_is_a and v_match.stake_locked_a)
     or (v_is_b and v_match.stake_locked_b) then
    return v_match; -- idempotent
  end if;

  select remaining_time_t, is_dead
    into v_remaining, v_dead
  from public.profiles
  where id = v_player_id
  for update;

  if not found then
    raise exception 'profile not found for user %', v_player_id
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
  where id = v_player_id;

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

comment on function public.lock_time_snatch_stake(uuid) is
  'Deduct stake_t from auth.uid() profile; when both locked, start 45s duel.';

-- ---------------------------------------------------------------------------
-- settle_time_snatch_match — pay pot from match state (no client winner id)
-- ---------------------------------------------------------------------------
create or replace function public.settle_time_snatch_match(
  p_match_id uuid
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_match public.time_snatch_matches;
  v_winner uuid;
  v_pot bigint;
  v_now timestamptz := now();
begin
  if v_caller is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_match
  from public.time_snatch_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  if v_caller is distinct from v_match.player_a
     and v_caller is distinct from v_match.player_b then
    raise exception 'user % is not a participant in match %',
      v_caller, p_match_id
      using errcode = '42501';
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

  -- Winner derived only from persisted match HP / damage (never client input).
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

  v_pot := v_match.stake_t * 2;

  if v_winner is null then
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

comment on function public.settle_time_snatch_match(uuid) is
  'Participant-only settle. Winner from persisted match HP/damage only; pot 2×stake or draw refund.';

-- ---------------------------------------------------------------------------
-- submit_time_snatch_command — store caller's command; server resolves round
-- Damage / HP are computed here (SNATCH>CHARGE, GUARD>SNATCH, CHARGE>GUARD).
-- Clients never supply combat totals or winners.
-- ---------------------------------------------------------------------------
create or replace function public.submit_time_snatch_command(
  p_match_id uuid,
  p_command text
)
returns public.time_snatch_matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_match public.time_snatch_matches;
  v_round public.time_snatch_rounds;
  v_round_number int;
  v_cmd_a text;
  v_cmd_b text;
  v_result text;
  v_damage_to_a int := 0;
  v_damage_to_b int := 0;
  v_now timestamptz := now();
  v_is_a boolean;
  v_is_b boolean;
begin
  if v_caller is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if p_command is null or p_command not in ('SNATCH', 'GUARD', 'CHARGE') then
    raise exception 'invalid command' using errcode = '22023';
  end if;

  select * into v_match
  from public.time_snatch_matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  v_is_a := v_match.player_a = v_caller;
  v_is_b := v_match.player_b = v_caller;

  if not v_is_a and not v_is_b then
    raise exception 'user % is not a participant in match %',
      v_caller, p_match_id
      using errcode = '42501';
  end if;

  if v_match.status <> 'active' then
    raise exception 'match % is not active' using errcode = 'P0001';
  end if;

  v_round_number := greatest(v_match.round_number, 1);

  select * into v_round
  from public.time_snatch_rounds
  where match_id = p_match_id
    and round_number = v_round_number
  for update;

  if not found then
    insert into public.time_snatch_rounds (match_id, round_number)
    values (p_match_id, v_round_number)
    returning * into v_round;
  end if;

  if v_round.resolved_at is not null then
    -- Advance to next open round if current already resolved.
    v_round_number := v_round_number + 1;
    insert into public.time_snatch_rounds (match_id, round_number)
    values (p_match_id, v_round_number)
    on conflict (match_id, round_number) do nothing;

    select * into v_round
    from public.time_snatch_rounds
    where match_id = p_match_id
      and round_number = v_round_number
    for update;
  end if;

  if v_is_a then
    if v_round.command_a is not null then
      raise exception 'command already submitted for this round'
        using errcode = 'P0001';
    end if;
    update public.time_snatch_rounds
    set command_a = p_command
    where id = v_round.id
    returning * into v_round;
  else
    if v_round.command_b is not null then
      raise exception 'command already submitted for this round'
        using errcode = 'P0001';
    end if;
    update public.time_snatch_rounds
    set command_b = p_command
    where id = v_round.id
    returning * into v_round;
  end if;

  v_cmd_a := v_round.command_a;
  v_cmd_b := v_round.command_b;

  -- Both commands in → server resolves (never trust client damage).
  if v_cmd_a is not null and v_cmd_b is not null then
    if v_cmd_a = v_cmd_b then
      v_result := 'tie';
      v_damage_to_a := 0;
      v_damage_to_b := 0;
    elsif (v_cmd_a = 'SNATCH' and v_cmd_b = 'CHARGE')
       or (v_cmd_a = 'GUARD' and v_cmd_b = 'SNATCH')
       or (v_cmd_a = 'CHARGE' and v_cmd_b = 'GUARD') then
      v_result := 'a_wins';
      v_damage_to_a := 0;
      v_damage_to_b := 1;
    else
      v_result := 'b_wins';
      v_damage_to_a := 1;
      v_damage_to_b := 0;
    end if;

    update public.time_snatch_rounds
    set result = v_result,
        damage_to_a = v_damage_to_a,
        damage_to_b = v_damage_to_b,
        resolved_at = v_now
    where id = v_round.id;

    update public.time_snatch_matches
    set match_life_a = greatest(0, match_life_a - v_damage_to_a),
        match_life_b = greatest(0, match_life_b - v_damage_to_b),
        damage_dealt_a = damage_dealt_a + v_damage_to_b,
        damage_dealt_b = damage_dealt_b + v_damage_to_a,
        round_number = v_round_number
    where id = p_match_id
    returning * into v_match;

    -- Open the next round shell when the duel continues.
    if v_match.match_life_a > 0 and v_match.match_life_b > 0 then
      insert into public.time_snatch_rounds (match_id, round_number)
      values (p_match_id, v_round_number + 1)
      on conflict (match_id, round_number) do nothing;

      update public.time_snatch_matches
      set round_number = v_round_number + 1
      where id = p_match_id
      returning * into v_match;
    end if;
  else
    select * into v_match
    from public.time_snatch_matches
    where id = p_match_id;
  end if;

  return v_match;
end;
$$;

comment on function public.submit_time_snatch_command(uuid, text) is
  'Participant submits SNATCH/GUARD/CHARGE; server resolves damage when both commands are in.';

-- ---------------------------------------------------------------------------
-- Row Level Security (participant-scoped snatch tables)
-- ---------------------------------------------------------------------------
alter table public.time_snatch_matches enable row level security;
alter table public.time_snatch_rounds enable row level security;

drop policy if exists time_snatch_matches_select on public.time_snatch_matches;
create policy time_snatch_matches_select on public.time_snatch_matches
  for select to authenticated
  using (
    status = 'waiting'
    or auth.uid() = player_a
    or auth.uid() = player_b
  );

drop policy if exists time_snatch_rounds_select on public.time_snatch_rounds;
create policy time_snatch_rounds_select on public.time_snatch_rounds
  for select to authenticated
  using (
    exists (
      select 1
      from public.time_snatch_matches m
      where m.id = match_id
        and (auth.uid() = m.player_a or auth.uid() = m.player_b)
    )
  );

-- Writes go through SECURITY DEFINER RPCs (no direct insert/update policies).
revoke all on table public.time_snatch_matches from authenticated;
grant select on table public.time_snatch_matches to authenticated;
revoke all on table public.time_snatch_rounds from authenticated;
grant select on table public.time_snatch_rounds to authenticated;

revoke all on function public.create_time_snatch_match(text) from public;
revoke all on function public.join_time_snatch_match(uuid) from public;
revoke all on function public.lock_time_snatch_stake(uuid) from public;
revoke all on function public.settle_time_snatch_match(uuid) from public;
revoke all on function public.submit_time_snatch_command(uuid, text) from public;

grant execute on function public.create_time_snatch_match(text) to authenticated;
grant execute on function public.join_time_snatch_match(uuid) to authenticated;
grant execute on function public.lock_time_snatch_stake(uuid) to authenticated;
grant execute on function public.settle_time_snatch_match(uuid) to authenticated;
grant execute on function public.submit_time_snatch_command(uuid, text) to authenticated;
