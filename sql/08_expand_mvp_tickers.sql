-- TIME — MVP ticker expansion (stocks / crypto / real estate).
-- Idempotent follow-up to 06_expand_assets.sql for existing DBs.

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

-- Re-apply buy/sell allowlists from 05_trade_assets.sql after this migration.
