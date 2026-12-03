begin;

-- Website intake spam quarantine.
-- Saves a screened-out website lead and its contact in one transaction, but
-- enqueues NO workflow event (so no team alert, Discord ping, customer email
-- or text) and NO GoHighLevel delivery job. Staff restore it with "Not spam",
-- which enqueues the normal website.form.submitted workflow once.
--
-- Rollback: this only adds a function. Dropping it is safe at any time:
--   drop function if exists public.remodel_capture_quarantined_website_lead(uuid,jsonb,jsonb,boolean);
-- With the function missing, /api/leads fails open and processes every
-- submission normally (today's behaviour). Quarantined leads already saved
-- remain ordinary lead records with disposition "Spam".
create or replace function public.remodel_capture_quarantined_website_lead(
  p_organization_id uuid,
  p_contact jsonb,
  p_lead jsonb,
  p_match_existing boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_capture record;
begin
  if jsonb_typeof(p_lead) is distinct from 'object'
     or p_lead->>'disposition' is distinct from 'Spam'
     or jsonb_typeof(p_lead->'spamQuarantine') is distinct from 'object'
  then raise exception 'Invalid quarantined website lead'; end if;

  select * into v_capture
  from public.remodel_capture_website_lead(
    p_organization_id,
    p_contact,
    p_lead,
    p_match_existing,
    '[
      {"key":"contact","label":"Contact","status":"created"},
      {"key":"lead","label":"Lead","status":"created"}
    ]'::jsonb
  );

  -- No legacy run either: nothing should pick this lead up for follow-up.
  delete from public.remodel_automation_runs where id = v_capture.run_id;

  return jsonb_build_object(
    'contactId', v_capture.contact_id,
    'leadId', v_capture.lead_id,
    'contactReused', v_capture.contact_reused
  );
end;
$$;

revoke all on function public.remodel_capture_quarantined_website_lead(uuid,jsonb,jsonb,boolean)
  from public, anon, authenticated;
grant execute on function public.remodel_capture_quarantined_website_lead(uuid,jsonb,jsonb,boolean)
  to service_role;
notify pgrst, 'reload schema';
commit;
