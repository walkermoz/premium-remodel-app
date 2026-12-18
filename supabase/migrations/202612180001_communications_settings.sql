-- Organization-owned communication defaults. Existing messages and campaigns
-- keep their saved content; old configurations receive application defaults.
alter table public.remodel_business_config
  add column if not exists communications jsonb not null default '{}'::jsonb;
alter table public.remodel_business_config
  add constraint remodel_business_config_communications_object
  check (jsonb_typeof(communications) = 'object');
