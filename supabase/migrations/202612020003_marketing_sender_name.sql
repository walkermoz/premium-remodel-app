begin;

alter table public.remodel_marketing_campaigns
  add column sender_name text;

alter table public.remodel_marketing_deliveries
  add column sender_name text;

notify pgrst, 'reload schema';
commit;
