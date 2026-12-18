export interface DiscordLeadInput {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  zip?: string;
  address?: string;
  project?: string;
  project_description?: string;
}

export interface DiscordNotificationResult {
  status: "sent" | "failed" | "unknown" | "not_configured";
  attemptedAt: string;
  detail?: string;
}

function safeDiscordText(value: string) {
  return value.replace(/@/g, "@\u200b").replace(/\r/g, "");
}

export function buildDiscordLeadMessage(
  lead: DiscordLeadInput,
  timestamp = new Date(),
  businessName = "ServiceBuddy",
) {
  const name = `${lead.first_name || ""} ${lead.last_name || ""}`.trim();
  const phone = lead.phone ? safeDiscordText(lead.phone) : "";
  const address = [lead.address, lead.zip].filter(Boolean).join(", ");
  const fields: { name: string; value: string; inline: boolean }[] = [];

  if (name)
    fields.push({
      name: "👤 Name",
      value: safeDiscordText(name),
      inline: true,
    });
  if (lead.email)
    fields.push({
      name: "📧 Email",
      value: safeDiscordText(lead.email),
      inline: true,
    });
  if (phone)
    fields.push({
      name: "📞 Phone",
      value: `[📞 Call ${phone}](tel:${phone})`,
      inline: true,
    });
  if (address)
    fields.push({
      name: "📍 Address",
      value: safeDiscordText(address),
      inline: false,
    });
  if (lead.project)
    fields.push({
      name: "🛠 Project",
      value: safeDiscordText(lead.project),
      inline: false,
    });
  if (lead.project_description)
    fields.push({
      name: "📍 Project Description",
      value: safeDiscordText(lead.project_description).slice(0, 1024),
      inline: false,
    });

  return {
    username: safeDiscordText(businessName).slice(0,76)+" Bot",
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: "🔔 New Lead - "+safeDiscordText(businessName),
        description: "🔥 New inbound lead ready for follow-up",
        color: 3066993,
        fields,
        footer: { text: safeDiscordText(businessName)+" Lead Intake" },
        timestamp: timestamp.toISOString(),
      },
    ],
  };
}

export function configuredDiscordLeadWebhook() {
  const value = process.env.DISCORD_LEAD_WEBHOOK_URL;
  if (!value) return null;
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "discord.com" ||
    !url.pathname.startsWith("/api/webhooks/")
  ) {
    throw new Error("Discord webhook configuration is invalid.");
  }
  return url.toString();
}

export async function sendDiscordLeadNotification(
  lead: DiscordLeadInput,
  businessName: string,
): Promise<DiscordNotificationResult> {
  const attemptedAt = new Date().toISOString();
  let webhook: string | null;
  try {
    webhook = configuredDiscordLeadWebhook();
  } catch {
    return { status: "failed", attemptedAt, detail: "Invalid configuration" };
  }
  if (!webhook) return { status: "not_configured", attemptedAt };

  try {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildDiscordLeadMessage(lead,new Date(),businessName)),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return {
        status: response.status >= 500 ? "unknown" : "failed",
        attemptedAt,
        detail: `Discord returned HTTP ${response.status}`,
      };
    }
    return { status: "sent", attemptedAt };
  } catch {
    return {
      status: "unknown",
      attemptedAt,
      detail: "Delivery could not be confirmed",
    };
  }
}

export async function sendDiscordWorkflowNotification(input: {
  title: string;
  body: string;
  businessName:string;
}) {
  const attemptedAt = new Date().toISOString();
  let webhook: string | null;
  try {
    webhook = configuredDiscordLeadWebhook();
  } catch {
    return { status: "failed" as const, attemptedAt, detail: "Invalid configuration" };
  }
  if (!webhook)
    return { status: "not_configured" as const, attemptedAt };
  try {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: safeDiscordText(input.businessName).slice(0,76)+" Bot",
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: safeDiscordText(input.title).slice(0, 256),
            description: safeDiscordText(input.body).slice(0, 4_096),
            color: 3066993,
            timestamp: attemptedAt,
          },
        ],
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok)
      return {
        status: response.status >= 500 ? "unknown" as const : "failed" as const,
        attemptedAt,
        detail: `Discord returned HTTP ${response.status}`,
      };
    return { status: "sent" as const, attemptedAt };
  } catch {
    return {
      status: "unknown" as const,
      attemptedAt,
      detail: "Delivery could not be confirmed",
    };
  }
}
