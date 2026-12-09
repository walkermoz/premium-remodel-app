begin;
-- Private per-person event cache. It never enters shared remodel_records or customer portals.
alter table public.remodel_google_calendar_connections
  add column if not exists personal_events_enabled boolean not null default false,
  add column if not exists imported_events jsonb not null default '[]'::jsonb,
  add column if not exists schedule_state jsonb not null default '{}'::jsonb,
  add column if not exists sync_lock_token uuid,
  add column if not exists sync_lock_until timestamptz;
-- Existing RLS and service_role-only grants on the connection table also protect these fields.
notify pgrst, 'reload schema';
commit;
