begin;

alter table public.remodel_marketing_deliveries
  add column if not exists sender_email text;

update public.remodel_marketing_deliveries as delivery
set sender_email = coalesce(campaign.sender_email, company_mail.google_email)
from public.remodel_marketing_campaigns as campaign
left join public.remodel_google_mail_connections as company_mail
  on company_mail.organization_id = campaign.organization_id
where delivery.campaign_id = campaign.id
  and delivery.organization_id = campaign.organization_id
  and delivery.sender_email is null
  and delivery.state in ('sending', 'sent', 'failed', 'unknown');

notify pgrst, 'reload schema';
commit;
