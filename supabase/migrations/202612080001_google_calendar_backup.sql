begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- The worker receives IDs only; it rechecks active membership before syncing.
create or replace function public.remodel_calendar_backup_candidates(p_limit integer default 5)
returns table (organization_id uuid, profile_id uuid)
language sql stable security definer set search_path = '' as $$
  select c.organization_id, c.profile_id
  from public.remodel_google_calendar_connections c
  join public.remodel_memberships m on m.organization_id = c.organization_id
    and m.profile_id = c.profile_id and m.active
  join public.profiles p on p.id = c.profile_id and p.active
  where c.refresh_token_ciphertext is not null and c.disconnected_at is null
  order by c.updated_at asc, c.organization_id, c.profile_id
  limit greatest(1, least(coalesce(p_limit, 5), 5));
$$;
revoke all on function public.remodel_calendar_backup_candidates(integer) from public, anon, authenticated;
grant execute on function public.remodel_calendar_backup_candidates(integer) to service_role;

-- Vault keeps the dedicated worker credential out of cron.job.command and logs.
create or replace function public.remodel_enqueue_google_calendar_backup()
returns bigint language plpgsql security definer set search_path = '' as $$
declare worker_secret text; signed_at text; signature text;
begin
  select decrypted_secret into worker_secret from vault.decrypted_secrets
    where name = 'servicebuddy_google_calendar_backup' limit 1;
  if worker_secret is null or length(worker_secret) < 32 then
    raise exception 'Calendar backup worker credential is not configured';
  end if;
  signed_at := floor(extract(epoch from clock_timestamp()))::bigint::text;
  signature := encode(extensions.hmac(
    convert_to('calendar-backup:' || signed_at, 'UTF8'),
    convert_to(worker_secret, 'UTF8'), 'sha256'), 'hex');
  return net.http_post(
    url := 'https://servicebuddy-ui.vercel.app/api/google-calendar/worker',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || signed_at || '.' || signature),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
end;
$$;
revoke all on function public.remodel_enqueue_google_calendar_backup() from public, anon, authenticated;
grant execute on function public.remodel_enqueue_google_calendar_backup() to service_role;

-- Activate explicitly after production has the endpoint and Vault credential.
do $$
declare backup_job bigint;
begin
  if not exists(select 1 from cron.job where jobname = 'servicebuddy-google-calendar-backup') then
    select cron.schedule('servicebuddy-google-calendar-backup', '*/5 * * * *',
      'select public.remodel_enqueue_google_calendar_backup();') into backup_job;
    perform cron.alter_job(backup_job, active := false);
  end if;
end;
$$;

commit;
