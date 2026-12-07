-- Remove a project and its workspace records in one transaction. Preserve
-- signed paperwork and payment history, and keep any source quote independent.
create or replace function public.remodel_delete_project(
  target_organization uuid, target_id uuid, target_actor uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  project_record public.remodel_records%rowtype;
  file_paths jsonb;
  stamp text := to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if not exists (
    select 1 from public.profiles p
    join public.remodel_memberships m on m.profile_id = p.id
    where p.id = target_actor and p.active and m.active
      and m.organization_id = target_organization
      and m.role in ('owner', 'admin')
  ) then
    raise exception 'Organization administrator required';
  end if;

  select * into project_record from public.remodel_records
    where organization_id = target_organization and id = target_id and kind = 'project'
    for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;

  if nullif(project_record.data->>'quoteAcceptedAt', '') is not null
    or project_record.data->>'quoteAcceptance' is not null
    or project_record.data->>'msaAgreement' is not null
  then return jsonb_build_object('status', 'paperwork'); end if;

  if exists (
    select 1 from public.remodel_agreement_packets
    where organization_id = target_organization and project_id = target_id
  ) then return jsonb_build_object('status', 'paperwork'); end if;

  if exists (
    select 1 from public.remodel_records
    where organization_id = target_organization and project_id = target_id
      and kind = 'activity'
      and (data->>'activityType' = 'Payment received' or data ? 'stripeSessionId')
  ) then return jsonb_build_object('status', 'payments'); end if;

  select coalesce(jsonb_agg(data->>'path') filter (where data->>'path' is not null), '[]'::jsonb)
    into file_paths from public.remodel_records
    where organization_id = target_organization and project_id = target_id
      and kind = 'attachment';

  -- Quotes remain available, but no longer point to a deleted project.
  update public.remodel_records
    set data = (data - 'linkedProjectId') || jsonb_build_object('updatedAt', stamp),
        updated_at = stamp, updated_by = target_actor
    where organization_id = target_organization and kind = 'quote'
      and data->>'linkedProjectId' = target_id::text;

  update public.remodel_records set updated_by = target_actor
    where organization_id = target_organization and project_id = target_id;
  delete from public.remodel_records
    where organization_id = target_organization and project_id = target_id;
  update public.remodel_records set updated_by = target_actor
    where organization_id = target_organization and id = target_id;
  delete from public.remodel_records
    where organization_id = target_organization and id = target_id;
  return jsonb_build_object('status', 'deleted', 'paths', file_paths);
end;
$$;
revoke all on function public.remodel_delete_project(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.remodel_delete_project(uuid,uuid,uuid) to service_role;
