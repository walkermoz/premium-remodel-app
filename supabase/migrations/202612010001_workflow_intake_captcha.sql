begin;

-- Import an existing deployment-level CAPTCHA into one organization's workflow.
-- Service-role only. Old versions and unpublished edits are retained in history.
create or replace function public.remodel_import_workflow_intake_captcha(
  p_organization_id uuid, p_workflow_id uuid, p_policy jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_workflow public.remodel_workflows%rowtype;
  v_published public.remodel_workflow_versions%rowtype;
  v_source public.remodel_workflow_versions%rowtype;
  v_graph jsonb;
  v_nodes jsonb;
  v_number bigint;
  v_id uuid;
  v_published_id uuid;
  v_draft_id uuid;
begin
  if jsonb_typeof(p_policy) is distinct from 'object' or p_policy->'enabled' is distinct from 'true'::jsonb
     or jsonb_typeof(p_policy->'allowedHostnames') is distinct from 'array'
     or jsonb_array_length(p_policy->'allowedHostnames') < 1 then
    raise exception 'A complete enabled CAPTCHA policy is required';
  end if;
  if not exists(select 1 from public.remodel_organization_secrets
    where organization_id = p_organization_id and id = (p_policy->>'secretId')::uuid) then
    raise exception 'CAPTCHA secret must belong to this organization';
  end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'remodel-workflow:' || p_organization_id::text || ':' || p_workflow_id::text, 0));
  select * into v_workflow from public.remodel_workflows
    where organization_id = p_organization_id and id = p_workflow_id for update;
  if not found then raise exception 'Workflow not found'; end if;
  select * into v_published from public.remodel_workflow_versions
    where organization_id = p_organization_id and workflow_id = p_workflow_id
      and id = v_workflow.published_version_id and state = 'published';
  if not found then raise exception 'Published intake workflow not found'; end if;
  if not exists(select 1 from jsonb_array_elements(v_published.graph->'nodes') as node
    where node->>'type' = 'trigger.websiteFormSubmitted'
      and not (coalesce(node->'config','{}'::jsonb) ? 'captcha')) then
    return jsonb_build_object('result','unchanged');
  end if;
  select coalesce(max(version_number),0) into v_number
    from public.remodel_workflow_versions where workflow_id = p_workflow_id;
  v_draft_id := v_workflow.current_draft_version_id;
  for v_source in select * from public.remodel_workflow_versions
    where organization_id = p_organization_id and workflow_id = p_workflow_id
      and id in (v_workflow.published_version_id, v_workflow.current_draft_version_id)
    order by case when id = v_workflow.published_version_id then 0 else 1 end
  loop
    select jsonb_agg(case when node->>'type' = 'trigger.websiteFormSubmitted'
      and not (coalesce(node->'config','{}'::jsonb) ? 'captcha')
      then jsonb_set(node, '{config}', coalesce(node->'config','{}'::jsonb) || jsonb_build_object('captcha',p_policy), true) else node end order by ordinal)
      into v_nodes from jsonb_array_elements(v_source.graph->'nodes') with ordinality as entries(node, ordinal);
    v_graph := jsonb_set(v_source.graph, '{nodes}', v_nodes);
    v_number := v_number + 1;
    v_id := gen_random_uuid();
    insert into public.remodel_workflow_versions (
      id, organization_id, workflow_id, version_number, state, graph, settings,
      layout, metadata, change_note, published_at
    ) values (
      v_id, p_organization_id, p_workflow_id, v_number, v_source.state, v_graph,
      v_source.settings, v_source.layout,
      v_source.metadata || jsonb_build_object('migration','workflow-intake-captcha-v1'),
      'Imported existing website CAPTCHA into workflow trigger settings',
      case when v_source.id = v_workflow.published_version_id then now() else null end
    );
    update public.remodel_workflow_versions set state = 'retired' where id = v_source.id;
    if v_source.id = v_workflow.published_version_id then v_published_id := v_id;
    else v_draft_id := v_id; end if;
  end loop;
  update public.remodel_workflow_trigger_subscriptions set version_id = v_published_id
    where organization_id = p_organization_id and workflow_id = p_workflow_id
      and version_id = v_workflow.published_version_id;
  update public.remodel_workflows set published_version_id = v_published_id,
    current_draft_version_id = v_draft_id, draft_revision = draft_revision + 1,
    updated_at = now() where organization_id = p_organization_id and id = p_workflow_id;
  return jsonb_build_object('result','imported','publishedVersionId',v_published_id);
end;
$$;
revoke all on function public.remodel_import_workflow_intake_captcha(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.remodel_import_workflow_intake_captcha(uuid,uuid,jsonb) to service_role;

commit;
