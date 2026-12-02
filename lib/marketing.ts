import "server-only";

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { appOrigin, HttpError, type WorkspaceUser } from "./auth";
import { getBusinessConfig } from "./business-config";
import { getBusinessLogoBytes } from "./business-logo";
import { renderBusinessEmail } from "./email-template";
import {
  gmailAccessTokenForOrganization,
  gmailAccessTokenForMarketingSender,
  googleMailAddressForOrganization,
  marketingMailSendersForOrganization,
} from "./google-mail";
import { hasOrganizationCapability } from "./organization-permissions";
import { supabaseAdmin } from "./supabase/server";
import type { Contact } from "./types";

const emailSchema = z.email().max(320);
const campaignSchema = z.object({
  subject: z.string().trim().min(1).max(180),
  body: z.string().trim().min(1).max(20_000),
  contactIds: z.array(z.uuid()).min(1).max(500),
});

function groups<T>(values: T[], size = 100) {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size)
    result.push(values.slice(index, index + size));
  return result;
}

function cleanHeader(value: string) {
  if (/[\r\n\x00-\x1f\x7f]/.test(value))
    throw new HttpError(400, "Email headers contain invalid characters.");
  return value;
}

async function contactForOrganization(user: WorkspaceUser, contactId: string) {
  const { data, error } = await supabaseAdmin()
    .from("remodel_records")
    .select("id,data")
    .eq("organization_id", user.organizationId)
    .eq("kind", "contact")
    .eq("id", contactId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Contact not found.");
  return data.data as Contact;
}

export async function marketingOverview(user: WorkspaceUser) {
  const admin = supabaseAdmin();
  const [campaigns, sender, senders, canConnectSender, settings] =
    await Promise.all([
      admin
        .from("remodel_marketing_campaigns")
        .select("id,subject,body,mode,state,sender_email,created_at")
        .eq("organization_id", user.organizationId)
        .order("created_at", { ascending: false })
        .limit(25),
      googleMailAddressForOrganization(user.organizationId),
      marketingMailSendersForOrganization(user.organizationId),
      hasOrganizationCapability(user, "connections.manage"),
      admin
        .from("remodel_marketing_settings")
        .select("postal_address")
        .eq("organization_id", user.organizationId)
        .maybeSingle(),
    ]);
  if (campaigns.error) throw campaigns.error;
  if (settings.error) throw settings.error;
  const subscribers = [] as Array<{
    email: string;
    status: string;
    consent_source: string;
    consent_recorded_at: string;
  }>;
  for (let start = 0; ; start += 1000) {
    const page = await admin
      .from("remodel_marketing_subscribers")
      .select("email,status,consent_source,consent_recorded_at")
      .eq("organization_id", user.organizationId)
      .order("email")
      .range(start, start + 999);
    if (page.error) throw page.error;
    subscribers.push(...page.data);
    if (page.data.length < 1000) break;
  }
  const ids = campaigns.data.map((campaign) => campaign.id);
  const deliveries = [] as Array<Record<string, unknown>>;
  for (let start = 0; ids.length; start += 1000) {
    const page = await admin
      .from("remodel_marketing_deliveries")
      .select(
        "id,campaign_id,recipient_email,recipient_name,fields,subject,body,approved_at,state,error,completed_at",
      )
      .eq("organization_id", user.organizationId)
      .in("campaign_id", ids)
      .order("id")
      .range(start, start + 999);
    if (page.error) throw page.error;
    deliveries.push(...page.data);
    if (page.data.length < 1000) break;
  }
  return {
    sender,
    senders,
    canConnectSender,
    postalAddress: settings.data?.postal_address || "",
    aiReady: Boolean(process.env.OPENROUTER_API_KEY),
    campaigns: campaigns.data,
    subscribers,
    deliveries,
  };
}

export async function setMarketingCampaignSender(
  user: WorkspaceUser,
  campaignId: string,
  email: string,
) {
  const normalized = emailSchema.parse(email.trim().toLowerCase());
  const senders = await marketingMailSendersForOrganization(
    user.organizationId,
  );
  if (!senders.some((sender) => sender.email === normalized))
    throw new HttpError(409, "Connect this Gmail account before selecting it.");
  const result = await supabaseAdmin()
    .from("remodel_marketing_campaigns")
    .update({ sender_email: normalized, updated_at: new Date().toISOString() })
    .eq("organization_id", user.organizationId)
    .eq("id", campaignId)
    .eq("state", "draft")
    .select("id")
    .maybeSingle();
  if (result.error) throw result.error;
  if (!result.data)
    throw new HttpError(409, "The sender can only be changed before sending.");
}

async function selectedMarketingSender(
  organizationId: string,
  selected: string | null,
) {
  const primary = await googleMailAddressForOrganization(organizationId);
  const email = selected || primary;
  if (!email)
    throw new HttpError(409, "Connect a Gmail sender before sending email.");
  const senders = await marketingMailSendersForOrganization(organizationId);
  if (!senders.some((sender) => sender.email === email))
    throw new HttpError(409, "The selected Gmail sender is disconnected.");
  return {
    email,
    accessToken: () =>
      email === primary
        ? gmailAccessTokenForOrganization(organizationId)
        : gmailAccessTokenForMarketingSender(organizationId, email),
  };
}

export async function setMarketingPostalAddress(
  user: WorkspaceUser,
  postalAddress: string,
) {
  const address = postalAddress.trim();
  if (address.length < 10 || address.length > 500)
    throw new HttpError(
      400,
      "Enter the business's valid postal mailing address.",
    );
  const { error } = await supabaseAdmin()
    .from("remodel_marketing_settings")
    .upsert({
      organization_id: user.organizationId,
      postal_address: address,
      updated_at: new Date().toISOString(),
    });
  if (error) throw error;
}

export async function subscribeContact(
  user: WorkspaceUser,
  contactId: string,
  consentSource: string,
) {
  const contact = await contactForOrganization(user, contactId);
  const email = emailSchema.safeParse(contact.email?.trim().toLowerCase());
  if (!email.success) throw new HttpError(400, "Contact needs a valid email.");
  const source = consentSource.trim();
  if (source.length < 3 || source.length > 300)
    throw new HttpError(
      400,
      "Describe how this contact agreed to receive marketing email.",
    );
  const admin = supabaseAdmin();
  const existing = await admin
    .from("remodel_marketing_subscribers")
    .select("unsubscribe_token")
    .eq("organization_id", user.organizationId)
    .eq("email", email.data)
    .maybeSingle();
  if (existing.error) throw existing.error;
  const { error } = await admin.from("remodel_marketing_subscribers").upsert({
    organization_id: user.organizationId,
    email: email.data,
    contact_id: contactId,
    status: "subscribed",
    consent_source: source,
    consent_recorded_at: new Date().toISOString(),
    unsubscribe_token:
      existing.data?.unsubscribe_token || randomBytes(32).toString("base64url"),
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function suppressContact(user: WorkspaceUser, email: string) {
  const valid = emailSchema.parse(email.trim().toLowerCase());
  const { error } = await supabaseAdmin()
    .from("remodel_marketing_subscribers")
    .update({ status: "unsubscribed", updated_at: new Date().toISOString() })
    .eq("organization_id", user.organizationId)
    .eq("email", valid);
  if (error) throw error;
}

export async function createCampaign(user: WorkspaceUser, input: unknown) {
  const parsed = campaignSchema.parse(input);
  const ids = [...new Set(parsed.contactIds)];
  const admin = supabaseAdmin();
  const contactRows = [] as Array<{ id: string; data: Contact }>;
  for (const group of groups(ids)) {
    const result = await admin
      .from("remodel_records")
      .select("id,data")
      .eq("organization_id", user.organizationId)
      .eq("kind", "contact")
      .in("id", group);
    if (result.error) throw result.error;
    contactRows.push(...(result.data as Array<{ id: string; data: Contact }>));
  }
  const emails = contactRows
    .map((row) => row.data.email?.trim().toLowerCase())
    .filter(Boolean);
  const statuses = new Map<string, string>();
  for (const group of groups(emails)) {
    const result = await admin
      .from("remodel_marketing_subscribers")
      .select("email,status")
      .eq("organization_id", user.organizationId)
      .in("email", group);
    if (result.error) throw result.error;
    result.data.forEach((row) => statuses.set(row.email, row.status));
  }
  const recipients = new Map<string, { contactId: string; name: string }>();
  for (const row of contactRows) {
    const contact = row.data as Contact;
    const email = emailSchema.safeParse(contact.email?.trim().toLowerCase());
    if (email.success && statuses.get(email.data) !== "unsubscribed")
      recipients.set(email.data, {
        contactId: row.id,
        name: contact.firstName?.trim() || contact.name?.trim() || "",
      });
  }
  if (!recipients.size)
    throw new HttpError(400, "Select at least one eligible contact.");
  const newProspects = [...recipients]
    .filter(([email]) => !statuses.has(email))
    .map(([email, recipient]) => ({
      organization_id: user.organizationId,
      email,
      contact_id: recipient.contactId,
      status: "prospect",
      consent_source:
        "Existing contact selected for business outreach; no subscription recorded",
      unsubscribe_token: randomBytes(32).toString("base64url"),
    }));
  for (const group of groups(newProspects)) {
    const result = await admin
      .from("remodel_marketing_subscribers")
      .upsert(group, {
        onConflict: "organization_id,email",
        ignoreDuplicates: true,
      });
    if (result.error) throw result.error;
  }
  const created = await admin
    .from("remodel_marketing_campaigns")
    .insert({
      organization_id: user.organizationId,
      subject: parsed.subject,
      body: parsed.body,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (created.error) throw created.error;
  const deliveries = [...recipients].map(([email, recipient]) => ({
    organization_id: user.organizationId,
    campaign_id: created.data.id,
    contact_id: recipient.contactId,
    recipient_email: email,
    recipient_name: recipient.name,
  }));
  try {
    for (const group of groups(deliveries)) {
      const result = await admin
        .from("remodel_marketing_deliveries")
        .insert(group);
      if (result.error) throw result.error;
    }
  } catch (error) {
    await admin
      .from("remodel_marketing_campaigns")
      .delete()
      .eq("organization_id", user.organizationId)
      .eq("id", created.data.id);
    throw error;
  }
  return created.data.id as string;
}

function encodedSubject(subject: string) {
  return `=?UTF-8?B?${Buffer.from(cleanHeader(subject), "utf8").toString("base64")}?=`;
}

function mimeBody(value: string) {
  return (
    Buffer.from(value, "utf8")
      .toString("base64")
      .match(/.{1,76}/g)
      ?.join("\r\n") || ""
  );
}

type MarketingMessageInput = {
  sender: string;
  recipient: string;
  businessName: string;
  subject: string;
  body: string;
  website: string;
  phone: string;
  mailingAddress: string;
  unsubscribeUrl: string;
  advertisement?: boolean;
  logo?: Uint8Array | null;
  logoUrl?: string;
};

function renderMarketingMessage(input: MarketingMessageInput, preview = false) {
  const logoSrc = input.logo
    ? preview
      ? `data:image/png;base64,${Buffer.from(input.logo).toString("base64")}`
      : "cid:servicebuddy-business-logo"
    : input.logoUrl?.startsWith("https://")
      ? input.logoUrl
      : "";
  return renderBusinessEmail({
    preheader: input.subject,
    title: input.subject,
    message: input.body,
    logoSrc,
    business: {
      name: input.businessName,
      website: input.website,
      email: input.sender,
      phone: input.phone,
    },
    unsubscribe: {
      url: input.unsubscribeUrl,
      mailingAddress: input.mailingAddress,
      advertisement: input.advertisement,
    },
  });
}

export function marketingRawMessage(input: MarketingMessageInput) {
  const rendered = renderMarketingMessage(input);
  const boundary = `servicebuddy-marketing-${randomBytes(12).toString("hex")}`;
  const alternativeBoundary = `servicebuddy-marketing-alternative-${randomBytes(12).toString("hex")}`;
  const contentBoundary = input.logo ? alternativeBoundary : boundary;
  return Buffer.from(
    [
      `From: ${encodedSubject(input.businessName)} <${cleanHeader(input.sender)}>`,
      `To: ${cleanHeader(input.recipient)}`,
      `Subject: ${encodedSubject(input.subject)}`,
      `List-Unsubscribe: <${cleanHeader(input.unsubscribeUrl)}>`,
      "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
      "MIME-Version: 1.0",
      input.logo
        ? `Content-Type: multipart/related; boundary="${boundary}"`
        : `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      ...(input.logo
        ? [
            `--${boundary}`,
            `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
            "",
          ]
        : []),
      `--${contentBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      mimeBody(rendered.text),
      `--${contentBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      mimeBody(rendered.html),
      ...(input.logo
        ? [
            `--${alternativeBoundary}--`,
            `--${boundary}`,
            'Content-Type: image/png; name="business-logo.png"',
            "Content-Transfer-Encoding: base64",
            "Content-ID: <servicebuddy-business-logo>",
            'Content-Disposition: inline; filename="business-logo.png"',
            "",
            Buffer.from(input.logo)
              .toString("base64")
              .match(/.{1,76}/g)
              ?.join("\r\n") || "",
          ]
        : []),
      `--${boundary}--`,
      "",
    ].join("\r\n"),
    "utf8",
  ).toString("base64url");
}

export async function previewMarketingEmail(
  user: WorkspaceUser,
  campaignId: string,
  deliveryId: string,
  request: Request,
  overrides?: { subject: string; body: string },
) {
  const admin = supabaseAdmin();
  const [campaign, delivery, settings] = await Promise.all([
    admin
      .from("remodel_marketing_campaigns")
      .select("id,subject,body,mode,sender_email")
      .eq("organization_id", user.organizationId)
      .eq("id", campaignId)
      .maybeSingle(),
    admin
      .from("remodel_marketing_deliveries")
      .select("id,campaign_id,recipient_email,subject,body")
      .eq("organization_id", user.organizationId)
      .eq("campaign_id", campaignId)
      .eq("id", deliveryId)
      .maybeSingle(),
    admin
      .from("remodel_marketing_settings")
      .select("postal_address")
      .eq("organization_id", user.organizationId)
      .maybeSingle(),
  ]);
  if (campaign.error) throw campaign.error;
  if (delivery.error) throw delivery.error;
  if (settings.error) throw settings.error;
  if (!campaign.data || !delivery.data)
    throw new HttpError(404, "Marketing email not found.");
  const subscriber = await admin
    .from("remodel_marketing_subscribers")
    .select("status,unsubscribe_token")
    .eq("organization_id", user.organizationId)
    .eq("email", delivery.data.recipient_email)
    .maybeSingle();
  if (subscriber.error) throw subscriber.error;
  if (!subscriber.data)
    throw new HttpError(409, "The recipient is no longer in the audience.");
  const [config, logo, sender] = await Promise.all([
    getBusinessConfig(user),
    getBusinessLogoBytes(user.organizationId),
    selectedMarketingSender(user.organizationId, campaign.data.sender_email),
  ]);
  const subject =
    overrides?.subject ||
    (campaign.data.mode === "individual"
      ? delivery.data.subject
      : campaign.data.subject);
  const body =
    overrides?.body ||
    (campaign.data.mode === "individual"
      ? delivery.data.body
      : campaign.data.body);
  if (!subject || !body)
    throw new HttpError(409, "Generate a subject and message to preview.");
  const html = renderMarketingMessage(
    {
      sender: sender.email,
      recipient: delivery.data.recipient_email,
      businessName: config.profile.name,
      subject,
      body:
        campaign.data.mode === "individual"
          ? `${body}\n\nThanks,\n${config.profile.name}`
          : body,
      website: config.profile.website,
      phone: config.profile.phone,
      mailingAddress:
        settings.data?.postal_address?.trim() || "Add sender mailing address",
      unsubscribeUrl: `${appOrigin(request)}/marketing/unsubscribe/${subscriber.data.unsubscribe_token}`,
      advertisement: subscriber.data.status === "prospect",
      logo,
      logoUrl: config.profile.logoUrl,
    },
    true,
  ).html;
  return {
    html,
    sender: sender.email,
    recipient: delivery.data.recipient_email,
    subject,
  };
}

export async function sendNextCampaignEmail(
  user: WorkspaceUser,
  campaignId: string,
  request: Request,
  fetcher: typeof fetch = fetch,
) {
  const admin = supabaseAdmin();
  const campaign = await admin
    .from("remodel_marketing_campaigns")
    .select("id,subject,body,mode,state,sender_email")
    .eq("organization_id", user.organizationId)
    .eq("id", campaignId)
    .maybeSingle();
  if (campaign.error) throw campaign.error;
  if (!campaign.data) throw new HttpError(404, "Campaign not found.");
  if (campaign.data.state === "completed") return { outcome: "complete" };
  const [config, logo, sender] = await Promise.all([
    getBusinessConfig(user),
    getBusinessLogoBytes(user.organizationId),
    selectedMarketingSender(user.organizationId, campaign.data.sender_email),
  ]);
  const settings = await admin
    .from("remodel_marketing_settings")
    .select("postal_address")
    .eq("organization_id", user.organizationId)
    .maybeSingle();
  if (settings.error) throw settings.error;
  const address = settings.data?.postal_address?.trim() || "";
  if (!address)
    throw new HttpError(
      409,
      "Add a business mailing address in Marketing before sending email.",
    );
  const pending = await admin
    .from("remodel_marketing_deliveries")
    .select("id,recipient_email,subject,body,approved_at")
    .eq("organization_id", user.organizationId)
    .eq("campaign_id", campaignId)
    .eq("state", "pending")
    .order("id")
    .limit(1);
  if (pending.error) throw pending.error;
  if (!pending.data.length) {
    const active = await admin
      .from("remodel_marketing_deliveries")
      .select("id")
      .eq("organization_id", user.organizationId)
      .eq("campaign_id", campaignId)
      .eq("state", "sending")
      .limit(1);
    if (active.error) throw active.error;
    if (active.data.length) return { outcome: "busy" };
    if (campaign.data.mode === "individual") {
      const unfinished = await admin
        .from("remodel_marketing_deliveries")
        .select("id")
        .eq("organization_id", user.organizationId)
        .eq("campaign_id", campaignId)
        .in("state", [
          "needs_generation",
          "generating",
          "ready",
          "generation_failed",
        ])
        .limit(1);
      if (unfinished.error) throw unfinished.error;
      if (unfinished.data.length) return { outcome: "paused" };
    }
    const completed = await admin
      .from("remodel_marketing_campaigns")
      .update({ state: "completed", updated_at: new Date().toISOString() })
      .eq("organization_id", user.organizationId)
      .eq("id", campaignId);
    if (completed.error) throw completed.error;
    return { outcome: "complete" };
  }
  if (
    campaign.data.mode === "individual" &&
    (!pending.data[0].approved_at ||
      !pending.data[0].subject ||
      !pending.data[0].body)
  )
    throw new HttpError(409, "This personalized email has not been approved.");
  const delivery = await admin
    .from("remodel_marketing_deliveries")
    .update({ state: "sending", attempted_at: new Date().toISOString() })
    .eq("organization_id", user.organizationId)
    .eq("id", pending.data[0].id)
    .eq("state", "pending")
    .select("id,recipient_email,subject,body,approved_at")
    .maybeSingle();
  if (delivery.error) throw delivery.error;
  if (!delivery.data) return { outcome: "busy" };
  await admin
    .from("remodel_marketing_campaigns")
    .update({ state: "sending", updated_at: new Date().toISOString() })
    .eq("organization_id", user.organizationId)
    .eq("id", campaignId);
  const subscriber = await admin
    .from("remodel_marketing_subscribers")
    .select("status,unsubscribe_token")
    .eq("organization_id", user.organizationId)
    .eq("email", delivery.data.recipient_email)
    .maybeSingle();
  if (subscriber.error) throw subscriber.error;
  if (
    !subscriber.data ||
    subscriber.data.status === "unsubscribed" ||
    (subscriber.data.status !== "subscribed" &&
      subscriber.data.status !== "prospect")
  ) {
    await admin
      .from("remodel_marketing_deliveries")
      .update({
        state: "skipped",
        error: "Unsubscribed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", delivery.data.id);
    return { outcome: "skipped" };
  }
  const unsubscribeUrl = `${appOrigin(request)}/marketing/unsubscribe/${subscriber.data.unsubscribe_token}`;
  const raw = marketingRawMessage({
    sender: sender.email,
    recipient: delivery.data.recipient_email,
    businessName: config.profile.name,
    subject:
      campaign.data.mode === "individual"
        ? delivery.data.subject!
        : campaign.data.subject,
    body:
      campaign.data.mode === "individual"
        ? `${delivery.data.body}\n\nThanks,\n${config.profile.name}`
        : campaign.data.body,
    website: config.profile.website,
    phone: config.profile.phone,
    mailingAddress: address,
    unsubscribeUrl,
    advertisement: subscriber.data.status === "prospect",
    logo,
    logoUrl: config.profile.logoUrl,
  });
  let outcome: "sent" | "failed" | "unknown" = "unknown";
  let errorText: string | null = null;
  let messageId: string | null = null;
  try {
    const token = await sender.accessToken();
    const response = await fetcher(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (response.ok) {
      const payload = (await response.json()) as { id?: string };
      outcome = "sent";
      messageId = payload.id || null;
    } else {
      outcome = response.status >= 500 ? "unknown" : "failed";
      errorText = `Gmail returned HTTP ${response.status}.`;
    }
  } catch {
    errorText =
      "Delivery could not be confirmed. Check Gmail Sent before retrying.";
  }
  const { error } = await admin
    .from("remodel_marketing_deliveries")
    .update({
      state: outcome,
      google_message_id: messageId,
      error: errorText,
      completed_at: new Date().toISOString(),
    })
    .eq("organization_id", user.organizationId)
    .eq("id", delivery.data.id);
  if (error) throw error;
  return { outcome, recipient: delivery.data.recipient_email };
}
