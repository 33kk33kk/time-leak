-- TIME LEAK — atomic buy / sell RPCs
-- Spend or gain remaining_time_t by trading amount × market_prices.price_in_t.
-- Real client trades MUST go through these RPCs (or an API that calls them);
-- the Next.js mock path only simulates the same math in-process.
--
-- Cost / proceeds are integer T (bigint), matching profiles.remaining_time_t:
--   buy  cost     = ceil(amount × price_in_t)
--   sell proceeds = floor(amount × price_in_t)
-- Life is drained (apply_life_drain) before the trade so elapsed seconds
-- cannot be spent twice.

create or replace function public.buy_asset(
  p_user_id uuid,
  p_asset_id text,
  p_amount numeric
)
returns table (
  remaining_time_t bigint,
  is_dead boolean,
  asset_id text,
  amount numeric,
  price_in_t numeric,
  cost_t bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining bigint;
  v_dead boolean;
  v_price numeric;
  v_cost bigint;
  v_new_amount numeric;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be > 0'
      using errcode = '22023';
  end if;

  if p_asset_id not in ('STOCKS', 'CRYPTO', 'REAL_ESTATE') then
    raise exception 'invalid asset_id %', p_asset_id
      using errcode = '22023';
  end if;

  -- Drain life first so the balance checked below is current.
  perform public.apply_life_drain(p_user_id);

  select p.remaining_time_t, p.is_dead
    into v_remaining, v_dead
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'profile not found for user %', p_user_id
      using errcode = 'P0002';
  end if;

  if v_dead or v_remaining <= 0 then
    raise exception 'cannot trade while dead'
      using errcode = 'P0001';
  end if;

  select m.price_in_t
    into v_price
  from public.market_prices m
  where m.asset_id = p_asset_id
  for update;

  if not found or v_price is null then
    raise exception 'market price missing for %', p_asset_id
      using errcode = 'P0002';
  end if;

  v_cost := ceil(p_amount * v_price)::bigint;
  if v_cost <= 0 then
    raise exception 'trade cost must be > 0'
      using errcode = '22023';
  end if;

  if v_remaining < v_cost then
    raise exception 'insufficient life: need % T, have % T', v_cost, v_remaining
      using errcode = 'P0001';
  end if;

  v_remaining := v_remaining - v_cost;

  update public.profiles
  set remaining_time_t = v_remaining,
      is_dead = (v_remaining <= 0),
      last_calculated_at = coalesce(last_calculated_at, now())
  where id = p_user_id;

  insert into public.user_assets (user_id, asset_id, amount)
  values (p_user_id, p_asset_id, p_amount)
  on conflict (user_id, asset_id) do update
    set amount = public.user_assets.amount + excluded.amount
  returning public.user_assets.amount into v_new_amount;

  return query
    select
      v_remaining,
      (v_remaining <= 0),
      p_asset_id,
      v_new_amount,
      v_price,
      v_cost;
end;
$$;

comment on function public.buy_asset(uuid, text, numeric) is
  'Atomically spend remaining_time_t (ceil amount×price) to increase a holding.';

create or replace function public.sell_asset(
  p_user_id uuid,
  p_asset_id text,
  p_amount numeric
)
returns table (
  remaining_time_t bigint,
  is_dead boolean,
  asset_id text,
  amount numeric,
  price_in_t numeric,
  proceeds_t bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining bigint;
  v_dead boolean;
  v_price numeric;
  v_proceeds bigint;
  v_held numeric;
  v_new_amount numeric;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be > 0'
      using errcode = '22023';
  end if;

  if p_asset_id not in ('STOCKS', 'CRYPTO', 'REAL_ESTATE') then
    raise exception 'invalid asset_id %', p_asset_id
      using errcode = '22023';
  end if;

  perform public.apply_life_drain(p_user_id);

  select p.remaining_time_t, p.is_dead
    into v_remaining, v_dead
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'profile not found for user %', p_user_id
      using errcode = 'P0002';
  end if;

  if v_dead then
    raise exception 'cannot trade while dead'
      using errcode = 'P0001';
  end if;

  select m.price_in_t
    into v_price
  from public.market_prices m
  where m.asset_id = p_asset_id
  for update;

  if not found or v_price is null then
    raise exception 'market price missing for %', p_asset_id
      using errcode = 'P0002';
  end if;

  select ua.amount
    into v_held
  from public.user_assets ua
  where ua.user_id = p_user_id
    and ua.asset_id = p_asset_id
  for update;

  if not found or v_held is null or v_held < p_amount then
    raise exception 'insufficient holdings for %', p_asset_id
      using errcode = 'P0001';
  end if;

  v_proceeds := floor(p_amount * v_price)::bigint;
  if v_proceeds < 0 then
    raise exception 'invalid proceeds'
      using errcode = '22023';
  end if;

  v_new_amount := v_held - p_amount;
  v_remaining := v_remaining + v_proceeds;

  update public.profiles
  set remaining_time_t = v_remaining,
      is_dead = false,
      last_calculated_at = coalesce(last_calculated_at, now())
  where id = p_user_id;

  update public.user_assets
  set amount = v_new_amount
  where user_id = p_user_id
    and asset_id = p_asset_id;

  return query
    select
      v_remaining,
      false,
      p_asset_id,
      v_new_amount,
      v_price,
      v_proceeds;
end;
$$;

comment on function public.sell_asset(uuid, text, numeric) is
  'Atomically sell holdings for floor(amount×price) remaining_time_t.';

-- Optional grants (mirror apply_life_drain):
-- grant execute on function public.buy_asset(uuid, text, numeric) to authenticated;
-- grant execute on function public.sell_asset(uuid, text, numeric) to authenticated;
-- revoke all on function public.buy_asset(uuid, text, numeric) from public;
-- revoke all on function public.sell_asset(uuid, text, numeric) from public;
