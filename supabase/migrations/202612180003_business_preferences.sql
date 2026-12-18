-- Empty objects inherit organization-specific defaults until first save.
alter table public.remodel_business_config
  add column if not exists custom_fields jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_fields) = 'object'),
  add column if not exists portal jsonb not null default '{}'::jsonb check (jsonb_typeof(portal) = 'object'),
  add column if not exists project_types jsonb not null default '{}'::jsonb check (jsonb_typeof(project_types) = 'object'),
  add column if not exists legal_documents jsonb not null default '{}'::jsonb check (jsonb_typeof(legal_documents) = 'object');
