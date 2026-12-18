-- Explicit website ownership/routing; public callers never choose a default tenant.
create table public.remodel_public_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  origin text not null check (origin ~ '^https://[^/?#]+$'),
  verification_token text not null,
  verified_at timestamptz,
  enabled boolean not null default false,
  legacy_default boolean not null default false,
  legacy_delivery boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, origin)
);
create unique index remodel_public_sources_legacy_origin on public.remodel_public_sources(origin) where legacy_default;
alter table public.remodel_public_sources enable row level security;
revoke all on public.remodel_public_sources from public, anon, authenticated;
grant select on public.remodel_public_sources to authenticated;
grant all on public.remodel_public_sources to service_role;
create policy remodel_public_sources_read on public.remodel_public_sources for select to authenticated
using (organization_id = (select organization_id from public.remodel_current_member()));

-- One-time grandfathering of the already deployed integration, identified by
-- the locked legal-template registration, never by a company display name.
-- If that marker is ambiguous, seed nothing and require explicit DNS setup.
with legacy as (
  select min(organization_id::text)::uuid as organization_id
  from public.remodel_agreement_templates
  where template_key = 'premium_remodel_master_services_agreement'
    and source_type = 'legacy_premium_msa'
  having count(distinct organization_id) = 1
), origins(origin, legacy_delivery) as (values
  ('https://premiumremodel.com', true),
  ('https://www.premiumremodel.com', true),
  ('https://plhi.vercel.app', true),
  ('https://servicebuddy-ui.vercel.app', false),
  ('https://dashboard.premiumremodel.com', false)
)
insert into public.remodel_public_sources(organization_id, origin, verification_token, verified_at, enabled, legacy_default, legacy_delivery)
select legacy.organization_id, origins.origin, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), now(), true, true, origins.legacy_delivery
from legacy cross join origins
where legacy.organization_id is not null;

-- Processor destinations are platform-managed connection secrets. They are
-- never exposed through tenant/public configuration or authenticated SELECT.
create table public.remodel_website_delivery_config (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  url text not null check (url ~ '^https://'),
  created_at timestamptz not null default now()
);
alter table public.remodel_website_delivery_config enable row level security;
revoke all on public.remodel_website_delivery_config from public, anon, authenticated;
grant all on public.remodel_website_delivery_config to service_role;
