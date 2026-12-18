-- Keep quote-scoped internal values on the quote, separate from project fields.
-- Existing conversion authorization, row locking, version checks and side effects are unchanged.
create or replace function public.remodel_create_project_from_quote(p_org uuid,p_quote uuid,p_actor uuid,p_version text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare q public.remodel_records%rowtype; proj jsonb; new_project_id uuid; row_item public.remodel_records%rowtype; new_id uuid; stamp text := to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
 select * into q from remodel_records where organization_id=p_org and id=p_quote and kind='quote' for update;
 if not found then raise exception 'quote_not_found'; end if;
 if q.data->>'linkedProjectId' is not null then
   select data into proj from remodel_records where organization_id=p_org and id=(q.data->>'linkedProjectId')::uuid and kind='project';
   if proj is null then raise exception 'linked_project_missing'; end if;
   return proj;
 end if;
 if q.data->>'updatedAt' <> p_version then raise exception 'quote_changed'; end if;
 if not exists(select 1 from remodel_records where organization_id=p_org and kind='scope' and project_id=p_quote) then raise exception 'quote_scope_missing'; end if;
 new_project_id := gen_random_uuid();
 proj := (q.data - 'linkedProjectId' - 'customFieldValues') || jsonb_build_object('id',new_project_id,'sourceQuoteId',p_quote,'status','Planning','createdAt',stamp,'updatedAt',stamp,'completedDate','');
 insert into remodel_records(id,organization_id,created_by,updated_by,kind,data,updated_at) values(new_project_id,p_org,p_actor,p_actor,'project',proj,stamp);
 for row_item in select * from remodel_records where organization_id=p_org and project_id=p_quote and kind='scope' loop
   new_id := gen_random_uuid();
   insert into remodel_records(id,organization_id,created_by,updated_by,kind,project_id,data,updated_at)
   values(new_id,p_org,p_actor,p_actor,'scope',new_project_id,row_item.data || jsonb_build_object('id',new_id,'projectId',new_project_id,'sourceQuoteItemId',row_item.id,'createdAt',stamp,'updatedAt',stamp),stamp);
 end loop;
 update remodel_records set data=data || jsonb_build_object('linkedProjectId',new_project_id,'updatedAt',stamp),updated_by=p_actor,updated_at=stamp where organization_id=p_org and id=p_quote;
 update remodel_agreement_packets set project_id=(proj->>'id')::uuid where organization_id=p_org and quote_id=p_quote;
 insert into remodel_client_links(organization_id,project_id,kind,created_by) values(p_org,new_project_id,'project',p_actor);
 return proj;
end $$;
revoke all on function public.remodel_create_project_from_quote(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.remodel_create_project_from_quote(uuid,uuid,uuid,text) to service_role;
