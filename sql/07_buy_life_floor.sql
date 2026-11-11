-- Buy safety: purchases must leave ≥ 1 hour (3600s) of remaining life.
-- Max spendable = remaining_time_t − 3600.

create or replace function public.buy_asset(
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
  v_user_id uuid := auth.uid();
  v_remaining bigint;
  v_dead boolean;
  v_price numeric;
  v_cost bigint;
  v_new_amount numeric;
  v_after bigint;
  c_min_life_after_buy constant bigint := 3600;
begin
  if v_user_id is null then
    raise exception 'not authenticated'
      using errcode = '28000';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be > 0'
      using errcode = '22023';
  end if;

  if p_asset_id not in (
    'STOCKS', 'AAPL', 'TSLA', 'NVDA', 'GOOGL', 'AMZN', 'META', 'MSFT',
    'CRYPTO', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'ADA', 'AVAX',
    'REAL_ESTATE', 'RE_TOKYO', 'RE_OSAKA', 'RE_OFFICE', 'RE_MALL', 'RE_LOGIS'
  ) then
    raise exception 'invalid asset_id %', p_asset_id
      using errcode = '22023';
  end if;

  perform public.apply_life_drain();

  select p.remaining_time_t, p.is_dead
    into v_remaining, v_dead
  from public.profiles p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception 'profile not found for user %', v_user_id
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
    raise exception 'missing market price for %', p_asset_id
      using errcode = 'P0002';
  end if;

  v_cost := ceil(p_amount * v_price);

  if v_cost <= 0 then
    raise exception 'trade cost must be > 0'
      using errcode = '22023';
  end if;

  v_after := v_remaining - v_cost;

  if v_after < c_min_life_after_buy then
    raise exception 'BUY_LIFE_FLOOR'
      using errcode = 'P0001';
  end if;

  update public.profiles
     set remaining_time_t = v_after,
         is_dead = v_after <= 0,
         last_calculated_at = now()
   where id = v_user_id
   returning public.profiles.remaining_time_t, public.profiles.is_dead
     into remaining_time_t, is_dead;

  insert into public.user_assets (user_id, asset_id, amount)
  values (v_user_id, p_asset_id, p_amount)
  on conflict (user_id, asset_id)
  do update set amount = public.user_assets.amount + excluded.amount
  returning public.user_assets.amount into v_new_amount;

  asset_id := p_asset_id;
  amount := v_new_amount;
  price_in_t := v_price;
  cost_t := v_cost;
  return next;
end;
$$;

comment on function public.buy_asset(text, numeric) is
  'Atomically spend remaining_time_t for auth.uid() (ceil amount×price). Refuses buys that would leave < 3600s life.';
