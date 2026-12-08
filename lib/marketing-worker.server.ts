import "server-only";

import { sendNextCampaignEmail } from "./marketing";
import { supabaseAdmin } from "./supabase/server";

const MAX_SENDS = 20;
const MAX_RUN_MS = 45_000;
const STALE_SEND_MS = 120_000;

export async function processMarketingCampaigns(request: Request) {
  const admin = supabaseAdmin();
  const startedAt = Date.now();
  let sent = 0;
  let skipped = 0;
  let paused = 0;
  const campaigns = await admin
    .from("remodel_marketing_campaigns")
    .select("id,organization_id")
    .eq("state", "sending")
    .order("updated_at")
    .limit(25);
  if (campaigns.error) throw campaigns.error;

  for (const campaign of campaigns.data) {
    if (sent + skipped >= MAX_SENDS || Date.now() - startedAt >= MAX_RUN_MS)
      break;
    const active = await admin
      .from("remodel_marketing_deliveries")
      .select("id,attempted_at")
      .eq("organization_id", campaign.organization_id)
      .eq("campaign_id", campaign.id)
      .eq("state", "sending")
      .limit(1);
    if (active.error) throw active.error;
    if (active.data.length) {
      const delivery = active.data[0];
      if (
        delivery.attempted_at &&
        Date.now() - new Date(delivery.attempted_at).getTime() < STALE_SEND_MS
      )
        continue;
      const marked = await admin
        .from("remodel_marketing_deliveries")
        .update({
          state: "unknown",
          error: "Send was interrupted. Check Gmail Sent before retrying.",
          completed_at: new Date().toISOString(),
        })
        .eq("id", delivery.id)
        .eq("state", "sending");
      if (marked.error) throw marked.error;
      await pauseCampaign(campaign.id, campaign.organization_id);
      paused++;
      continue;
    }
    while (sent + skipped < MAX_SENDS && Date.now() - startedAt < MAX_RUN_MS) {
      try {
        const result = await sendNextCampaignEmail(
          { organizationId: campaign.organization_id },
          campaign.id,
          request,
        );
        if (result.outcome === "sent") sent++;
        else if (result.outcome === "skipped") skipped++;
        else if (result.outcome === "failed" || result.outcome === "unknown") {
          await pauseCampaign(campaign.id, campaign.organization_id);
          paused++;
          break;
        } else {
          if (result.outcome === "paused") {
            await pauseCampaign(campaign.id, campaign.organization_id);
            paused++;
          }
          break;
        }
      } catch (error) {
        console.error("Marketing campaign send paused", campaign.id, error);
        const inFlight = await admin
          .from("remodel_marketing_deliveries")
          .select("id")
          .eq("organization_id", campaign.organization_id)
          .eq("campaign_id", campaign.id)
          .eq("state", "sending")
          .limit(1);
        if (inFlight.error) throw inFlight.error;
        if (inFlight.data?.[0]) {
          const marked = await admin
            .from("remodel_marketing_deliveries")
            .update({
              state: "unknown",
              error: "Send was interrupted. Check Gmail Sent before retrying.",
              completed_at: new Date().toISOString(),
            })
            .eq("id", inFlight.data[0].id)
            .eq("state", "sending");
          if (marked.error) throw marked.error;
        }
        const pending = await admin
          .from("remodel_marketing_deliveries")
          .select("id")
          .eq("organization_id", campaign.organization_id)
          .eq("campaign_id", campaign.id)
          .eq("state", "pending")
          .order("position", { ascending: true, nullsFirst: true })
          .limit(1);
        if (pending.error) throw pending.error;
        if (pending.data?.[0]) {
          const noted = await admin
            .from("remodel_marketing_deliveries")
            .update({
              error:
                "Sending paused. Check the Gmail connection and try again.",
            })
            .eq("id", pending.data[0].id);
          if (noted.error) throw noted.error;
        }
        await pauseCampaign(campaign.id, campaign.organization_id);
        paused++;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  return { campaigns: campaigns.data.length, sent, skipped, paused };
}

async function pauseCampaign(id: string, organizationId: string) {
  const { error } = await supabaseAdmin()
    .from("remodel_marketing_campaigns")
    .update({ state: "draft", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", organizationId)
    .eq("state", "sending");
  if (error) throw error;
}
