begin;

create table public.remodel_marketing_senders (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  google_account_id text not null,
  google_email text not null,
  connected_by uuid references public.profiles(id) on delete set null,
  refresh_token_ciphertext text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, google_account_id),
  unique (organization_id, google_email)
);

alter table public.remodel_marketing_senders enable row level security;
revoke all on public.remodel_marketing_senders from public, anon, authenticated;
grant all on public.remodel_marketing_senders to service_role;

alter table public.remodel_marketing_campaigns
  add column sender_email text;

notify pgrst, 'reload schema';
commit;
