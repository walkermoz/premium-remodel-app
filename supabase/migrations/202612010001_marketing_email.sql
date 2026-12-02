begin;

create table public.remodel_marketing_subscribers (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  contact_id uuid,
  status text not null check (status in ('subscribed', 'prospect', 'unsubscribed')),
  consent_source text not null,
  consent_recorded_at timestamptz not null default now(),
  unsubscribe_token text not null unique,
  updated_at timestamptz not null default now(),
  primary key (organization_id, email)
);

create table public.remodel_marketing_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  postal_address text not null,
  updated_at timestamptz not null default now()
);

create table public.remodel_marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  subject text not null,
  body text not null,
  mode text not null default 'bulk' check (mode in ('bulk', 'individual')),
  state text not null default 'draft' check (state in ('draft', 'sending', 'completed')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index remodel_marketing_campaigns_org_created
  on public.remodel_marketing_campaigns (organization_id, created_at desc);

create table public.remodel_marketing_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  campaign_id uuid not null references public.remodel_marketing_campaigns(id) on delete cascade,
  contact_id uuid,
  recipient_email text not null,
  recipient_name text not null default '',
  fields jsonb not null default '{}'::jsonb,
  subject text,
  body text,
  state text not null default 'pending'
    check (state in (
      'needs_generation', 'generating', 'ready', 'generation_failed',
      'pending', 'sending', 'sent', 'failed', 'unknown', 'skipped'
    )),
  approved_at timestamptz,
  google_message_id text,
  error text,
  attempted_at timestamptz,
  completed_at timestamptz,
  unique (campaign_id, recipient_email)
);

create index remodel_marketing_deliveries_campaign
  on public.remodel_marketing_deliveries (organization_id, campaign_id, state);

alter table public.remodel_marketing_subscribers enable row level security;
alter table public.remodel_marketing_settings enable row level security;
alter table public.remodel_marketing_campaigns enable row level security;
alter table public.remodel_marketing_deliveries enable row level security;
revoke all on public.remodel_marketing_subscribers, public.remodel_marketing_settings,
  public.remodel_marketing_campaigns,
  public.remodel_marketing_deliveries from public, anon, authenticated;
grant all on public.remodel_marketing_subscribers, public.remodel_marketing_settings,
  public.remodel_marketing_campaigns,
  public.remodel_marketing_deliveries to service_role;

-- Existing businesses can review the postal address already used for checks.
insert into public.remodel_marketing_settings (organization_id, postal_address)
select organization_id, trim(compliance->>'checkMailingAddress')
from public.remodel_business_config
where trim(coalesce(compliance->>'checkMailingAddress', '')) <> ''
on conflict (organization_id) do nothing;

-- Only organization administrators see this new section by default.
update public.remodel_business_config as config
set navigation = config.navigation || '["Marketing"]'::jsonb
where config.navigation <> '[]'::jsonb
  and not config.navigation @> '["Marketing"]'::jsonb;

update public.remodel_business_config as config
set role_navigation = jsonb_set(
  jsonb_set(
    config.role_navigation,
    '{owner}',
    case when coalesce(config.role_navigation->'owner', '[]'::jsonb) @> '["Marketing"]'::jsonb
      then config.role_navigation->'owner'
      else coalesce(config.role_navigation->'owner', '[]'::jsonb) || '["Marketing"]'::jsonb end,
    true
  ),
  '{admin}',
  case when coalesce(config.role_navigation->'admin', '[]'::jsonb) @> '["Marketing"]'::jsonb
    then config.role_navigation->'admin'
    else coalesce(config.role_navigation->'admin', '[]'::jsonb) || '["Marketing"]'::jsonb end,
  true
)
where config.role_navigation <> '{}'::jsonb
  and (
    not coalesce(config.role_navigation->'owner', '[]'::jsonb) @> '["Marketing"]'::jsonb
    or not coalesce(config.role_navigation->'admin', '[]'::jsonb) @> '["Marketing"]'::jsonb
  );

update public.remodel_business_config as config
set role_permissions = jsonb_set(
  jsonb_set(
    config.role_permissions,
    '{owner}',
    case when coalesce(config.role_permissions->'owner', '[]'::jsonb) @> '["marketing.manage"]'::jsonb
      then config.role_permissions->'owner'
      else coalesce(config.role_permissions->'owner', '[]'::jsonb) || '["marketing.manage"]'::jsonb end,
    true
  ),
  '{admin}',
  case when coalesce(config.role_permissions->'admin', '[]'::jsonb) @> '["marketing.manage"]'::jsonb
    then config.role_permissions->'admin'
    else coalesce(config.role_permissions->'admin', '[]'::jsonb) || '["marketing.manage"]'::jsonb end,
  true
)
where config.role_permissions <> '{}'::jsonb
  and (
    not coalesce(config.role_permissions->'owner', '[]'::jsonb) @> '["marketing.manage"]'::jsonb
    or not coalesce(config.role_permissions->'admin', '[]'::jsonb) @> '["marketing.manage"]'::jsonb
  );

notify pgrst, 'reload schema';
commit;
