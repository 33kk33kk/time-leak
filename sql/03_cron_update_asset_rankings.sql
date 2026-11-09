-- TIME LEAK — schedule update-asset-rankings every 30 minutes
-- Requires: pg_cron + pg_net (Supabase: enable both extensions in Dashboard).
-- Replace placeholders before running. Do NOT commit real project refs or secrets.
--
-- SERVICE-ROLE-ONLY PATH: the Edge Function must call Supabase with the
-- service role key. RLS on market_prices / asset_rankings allows authenticated
-- SELECT only — price ticks and ranking rewrites bypass RLS via service role.
-- Never expose that key to the browser or grant authenticated INSERT/UPDATE.

-- Extensions (once per project)
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- Option A (recommended on Supabase): Dashboard → Edge Functions → Schedules
--   Function: update-asset-rankings
--   Schedule: */30 * * * *   (every 30 minutes)
--   HTTP method: POST
--   Headers: Authorization: Bearer <SERVICE_ROLE_KEY>
-- No SQL needed if you use the Dashboard scheduler.
-- ---------------------------------------------------------------------------

-- Option B: pg_cron + pg_net invoke
-- Store the function URL + bearer in Vault (or a locked config table), not in
-- plain SQL. Example using vault secrets named:
--   time_leak_fn_url   = https://<PROJECT_REF>.supabase.co/functions/v1/update-asset-rankings
--   time_leak_fn_bearer = <SERVICE_ROLE_KEY>

-- Unschedule prior job if re-running this stub
-- select cron.unschedule('update-asset-rankings-30m');

select cron.schedule(
  'update-asset-rankings-30m',
  '*/30 * * * *',
  $$
  select
    net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'time_leak_fn_url'
        limit 1
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization',
          'Bearer ' || (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'time_leak_fn_bearer'
            limit 1
          )
      ),
      body := jsonb_build_object(
        'source', 'pg_cron',
        'job', 'update-asset-rankings-30m'
      )
    );
  $$
);

comment on extension pg_cron is
  'Schedules TIME LEAK update-asset-rankings every 30 minutes via pg_net.';

-- Manual one-shot invoke (ops / smoke test) — fill URL + bearer locally:
-- select net.http_post(
--   url := 'https://<PROJECT_REF>.supabase.co/functions/v1/update-asset-rankings',
--   headers := jsonb_build_object(
--     'Content-Type', 'application/json',
--     'Authorization', 'Bearer <SERVICE_ROLE_KEY>'
--   ),
--   body := '{}'::jsonb
-- );

-- Inspect recent cron runs:
-- select * from cron.job_run_details
-- where jobid = (select jobid from cron.job where jobname = 'update-asset-rankings-30m')
-- order by start_time desc
-- limit 20;
