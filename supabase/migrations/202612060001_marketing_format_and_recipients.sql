begin;

alter table public.remodel_marketing_campaigns
  add column email_format text not null default 'branded' check (email_format in ('branded','text'));
alter table public.remodel_marketing_deliveries
  add column email_format text check (email_format in ('branded','text')),
  add column position integer;

create function public.remodel_marketing_email_key(value text)
returns text language sql immutable strict set search_path = '' as $$
  select case when split_part(lower(trim(value)), '@', 2) in ('gmail.com','googlemail.com')
    then replace(split_part(split_part(lower(trim(value)), '@', 1), '+', 1), '.', '') || '@gmail.com'
    else lower(trim(value)) end
$$;

create function public.remodel_append_marketing_recipients(org_id uuid, target_campaign uuid, new_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  campaign public.remodel_marketing_campaigns%rowtype;
  row_value jsonb;
  address text;
  email_key text;
  added integer := 0;
  duplicates integer := 0;
  suppressed integer := 0;
  current_count integer;
  last_position integer;
begin
  select * into campaign from public.remodel_marketing_campaigns
    where organization_id = org_id and id = target_campaign and mode = 'individual' for update;
  if not found then raise exception 'Individual campaign not found.' using errcode = '22023'; end if;
  if new_rows is null or jsonb_typeof(new_rows) <> 'array' or jsonb_array_length(new_rows) not between 1 and 500 then
    raise exception 'Add between 1 and 500 contacts.' using errcode = '22023';
  end if;
  select count(*), coalesce(max(position),count(*)::integer) into current_count,last_position from public.remodel_marketing_deliveries
    where organization_id = org_id and campaign_id = target_campaign;
  for row_value in select value from jsonb_array_elements(new_rows) loop
    address := lower(trim(row_value->>'email'));
    if address is null or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      or length(address) > 320 or jsonb_typeof(row_value->'fields') is distinct from 'object' then
      raise exception 'Check contact email and fields.' using errcode = '22023';
    end if;
    email_key := public.remodel_marketing_email_key(address);
    if exists (select 1 from public.remodel_marketing_deliveries d
      where d.organization_id = org_id and d.campaign_id = target_campaign
      and public.remodel_marketing_email_key(d.recipient_email) = email_key) then
      duplicates := duplicates + 1; continue;
    end if;
    if exists (select 1 from public.remodel_marketing_subscribers s
      where s.organization_id = org_id and s.status = 'unsubscribed'
      and public.remodel_marketing_email_key(s.email) = email_key) then
      suppressed := suppressed + 1; continue;
    end if;
    if current_count + added >= 500 then
      raise exception 'Campaigns support up to 500 contacts. No rows were added; reduce the import size.' using errcode = '22023';
    end if;
    insert into public.remodel_marketing_subscribers
      (organization_id,email,status,consent_source,unsubscribe_token)
      values (org_id,address,'prospect','Added for individual business outreach; no subscription recorded',
        replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''))
      on conflict (organization_id,email) do nothing;
    insert into public.remodel_marketing_deliveries
      (organization_id,campaign_id,recipient_email,recipient_name,fields,state,position)
      values (org_id,target_campaign,address,coalesce(row_value->'fields'->>'contact_name',''),row_value->'fields','needs_generation',last_position+added+1);
    added := added + 1;
  end loop;
  if added > 0 then
    update public.remodel_marketing_campaigns set
      state = case when state = 'completed' then 'draft' else state end, updated_at = clock_timestamp()
      where organization_id = org_id and id = target_campaign;
  end if;
  return jsonb_build_object('added',added,'duplicates',duplicates,'suppressed',suppressed);
end
$$;

revoke all on function public.remodel_marketing_email_key(text) from public, anon, authenticated;
revoke all on function public.remodel_append_marketing_recipients(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.remodel_marketing_email_key(text) to service_role;
grant execute on function public.remodel_append_marketing_recipients(uuid,uuid,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
