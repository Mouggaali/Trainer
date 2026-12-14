-- Trainer app — free up database space (Supabase → SQL Editor).
-- Cause: the rest-push cron job (push.sql) runs every second, and pg_cron logs every run in
-- cron.job_run_details: 86,400 rows per day, which grows past the free 500 MB limit within weeks.
--
-- Run ONE step at a time: select its lines and press Run (runs only the selection).

-- STEP 1. Pause the every-second job, so it stops writing to the log while we clean up.
set session characteristics as transaction read write;
select cron.alter_job((select jobid from cron.job where jobname = 'trainer-rest-push'), active := false);

-- STEP 2. Empty the log. truncate gives the space back right away (delete would not).
set session characteristics as transaction read write;
truncate cron.job_run_details;

-- STEP 3. Keep it small from now on: every hour, delete log rows older than one hour.
select cron.schedule(
  'trainer-cron-log-cleanup',
  '0 * * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '1 hour' $$
);

-- STEP 4. Turn the rest-push job back on.
select cron.alter_job((select jobid from cron.job where jobname = 'trainer-rest-push'), active := true);

-- STEP 5. Check: total database size (should be a few MB now).
select pg_size_pretty(pg_database_size(current_database())) as database;
