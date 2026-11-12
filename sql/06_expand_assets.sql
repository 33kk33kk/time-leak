-- TIME — expand tradeable assets beyond STOCKS / CRYPTO / REAL_ESTATE.
-- Adds named stock + crypto tickers. Idempotent for fresh or existing DBs.
-- Apply after 01_schema.sql + 05_trade_assets.sql.

-- Relax / replace asset_id checks
alter table public.market_prices drop constraint if exists market_prices_asset_id_check;
alter table public.market_prices
  add constraint market_prices_asset_id_check
  check (asset_id in (
    'STOCKS', 'AAPL', 'TSLA', 'NVDA', 'GOOGL', 'AMZN', 'META', 'MSFT',
    'CRYPTO', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'ADA', 'AVAX',
    'REAL_ESTATE', 'RE_TOKYO', 'RE_OSAKA', 'RE_OFFICE', 'RE_MALL', 'RE_LOGIS'
  ));

alter table public.user_assets drop constraint if exists user_assets_asset_id_check;
alter table public.user_assets
  add constraint user_assets_asset_id_check
  check (asset_id in (
    'STOCKS', 'AAPL', 'TSLA', 'NVDA', 'GOOGL', 'AMZN', 'META', 'MSFT',
    'CRYPTO', 'BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'ADA', 'AVAX',
    'REAL_ESTATE', 'RE_TOKYO', 'RE_OSAKA', 'RE_OFFICE', 'RE_MALL', 'RE_LOGIS'
  ));

-- Seed new tickers (keep existing prices on conflict)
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

-- Rebuild buy/sell validation to accept expanded ids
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

  if v_remaining < v_cost then
    raise exception 'insufficient life: need % s, have % s', v_cost, v_remaining
      using errcode = 'P0001';
  end if;

  update public.profiles
     set remaining_time_t = v_remaining - v_cost,
         is_dead = (v_remaining - v_cost) <= 0,
         last_calculated_at = now()
   where id = v_user_id
   returning remaining_time_t, is_dead into remaining_time_t, is_dead;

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

create or replace function public.sell_asset(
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
  v_user_id uuid := auth.uid();
  v_remaining bigint;
  v_dead boolean;
  v_price numeric;
  v_proceeds bigint;
  v_held numeric;
  v_new_amount numeric;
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
    raise exception 'missing market price for %', p_asset_id
      using errcode = 'P0002';
  end if;

  select ua.amount into v_held
  from public.user_assets ua
  where ua.user_id = v_user_id and ua.asset_id = p_asset_id
  for update;

  if not found or v_held is null or v_held < p_amount then
    raise exception 'insufficient holdings for %', p_asset_id
      using errcode = 'P0001';
  end if;

  v_proceeds := floor(p_amount * v_price);

  update public.user_assets
     set amount = v_held - p_amount
   where user_id = v_user_id and asset_id = p_asset_id
   returning amount into v_new_amount;

  update public.profiles
     set remaining_time_t = v_remaining + v_proceeds,
         is_dead = false,
         last_calculated_at = now()
   where id = v_user_id
   returning remaining_time_t, is_dead into remaining_time_t, is_dead;

  asset_id := p_asset_id;
  amount := v_new_amount;
  price_in_t := v_price;
  proceeds_t := v_proceeds;
  return next;
end;
$$;

comment on function public.buy_asset(text, numeric) is
  'Atomically buy expanded asset set for auth.uid() for ceil(amount×price) life-seconds.';
comment on function public.sell_asset(text, numeric) is
  'Atomically sell expanded asset set for auth.uid() for floor(amount×price) life-seconds.';
