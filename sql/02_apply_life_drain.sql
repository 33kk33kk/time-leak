-- TIME LEAK — atomic life drain (preferred server path)
-- Call on every authenticated access before reading remaining_time_t.
-- Matches docs/time-leak-step2/lib/applyLifeDrain.ts

create or replace function public.apply_life_drain(p_user_id uuid)
returns table (
  remaining_time_t bigint,
  is_dead boolean,
  last_calculated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_remaining bigint;
  v_last timestamptz;
  v_dead boolean;
  v_elapsed bigint;
begin
  -- Lock the profile row so concurrent syncs cannot double-drain.
  select p.remaining_time_t, p.last_calculated_at, p.is_dead
    into v_remaining, v_last, v_dead
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'profile not found for user %', p_user_id
      using errcode = 'P0002';
  end if;

  if v_dead then
    update public.profiles
    set remaining_time_t = 0,
        last_calculated_at = v_now,
        is_dead = true
    where id = p_user_id;

    return query
      select 0::bigint, true, v_now;
    return;
  end if;

  if v_last is null then
    -- First access: stamp clock without draining.
    update public.profiles
    set last_calculated_at = v_now
    where id = p_user_id;

    return query
      select greatest(v_remaining, 0)::bigint, false, v_now;
    return;
  end if;

  v_elapsed := greatest(
    0,
    floor(extract(epoch from (v_now - v_last)))::bigint
  );
  v_remaining := greatest(0, v_remaining - v_elapsed);
  v_dead := v_remaining <= 0;

  if v_dead then
    v_remaining := 0;
  end if;

  update public.profiles
  set remaining_time_t = v_remaining,
      last_calculated_at = v_now,
      is_dead = v_dead
  where id = p_user_id;

  return query
    select v_remaining, v_dead, v_now;
end;
$$;

comment on function public.apply_life_drain(uuid) is
  'Atomically drain remaining_time_t by seconds since last_calculated_at; mark is_dead when depleted.';

-- Optional: allow authenticated callers to drain only themselves via RPC.
-- grant execute on function public.apply_life_drain(uuid) to authenticated;
-- Revoke public execute if using service-role-only from the API route:
-- revoke all on function public.apply_life_drain(uuid) from public;
