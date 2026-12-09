begin;
alter table public.remodel_marketing_deliveries
  add column sender_signature_html text,
  add column sender_signature_text text;
notify pgrst, 'reload schema';
commit;
