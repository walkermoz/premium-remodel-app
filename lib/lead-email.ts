import "server-only";

import { randomUUID } from "node:crypto";
import { HttpError } from "./auth";
import { getBusinessConfigForOrganization } from "./business-config";
import { getBusinessLogoBytes } from "./business-logo";
import { renderLeadAcknowledgement } from "./email-template";
import {
  communicationsDefaults,
  renderCommunicationTemplate,
  type CommunicationsSettings,
} from "./communications-settings";
import {
  gmailAccessTokenForOrganization,
  googleMailAddressForOrganization,
  googleMailConfigured,
} from "./google-mail";

export type LeadEmailResult = {
  status: "sent" | "failed" | "unknown" | "not_configured" | "skipped";
  attemptedAt: string;
  googleMessageId?: string;
  detail?: string;
};

function base64Lines(bytes: Uint8Array) {
  return (
    Buffer.from(bytes)
      .toString("base64")
      .match(/.{1,76}/g)
      ?.join("\r\n") || ""
  );
}

export function leadAcknowledgementRaw(
  recipientEmail: string,
  firstName: string,
  logo: Uint8Array | null,
  options: {
    business: { name: string; website: string; email: string; phone: string };
    fromEmail: string;
    communications?: CommunicationsSettings;
    customerName?: string;
    project?: string;
    subject?: string;
    body?: string;
    emailFormat?: "text" | "branded";
  },
) {
  if (/[\r\n\x00-\x1f\x7f]/.test(recipientEmail))
    throw new HttpError(400, "Email address contains invalid characters.");
  const relatedBoundary = `servicebuddy-related-${randomUUID()}`;
  const alternativeBoundary = `servicebuddy-alternative-${randomUUID()}`;
  const email = renderLeadAcknowledgement({
    firstName,
    logoSrc: logo ? undefined : "",
    business: options.business,
    communications: options.communications
      ? {
          ...options.communications,
          ...(options.emailFormat
            ? { defaultEmailFormat: options.emailFormat }
            : {}),
          ...(options.subject ? { leadSubjectTemplate: options.subject } : {}),
          ...(options.body ? { leadBodyTemplate: options.body } : {}),
        }
      : undefined,
    customerName: options.customerName,
    project: options.project,
  });
  const businessName = options.business.name;
  const fromEmail = options.fromEmail;
  const lines = [
    `From: ${businessName} <${fromEmail}>`,
    `To: ${recipientEmail}`,
    `Subject: =?UTF-8?B?${Buffer.from(options.subject || renderCommunicationTemplate((options.communications || communicationsDefaults).leadSubjectTemplate, { "business.name": businessName, "customer.firstName": firstName || "there", "customer.name": options.customerName || firstName || "there", "project.type": options.project || "project" })).toString("base64")}?=`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; boundary="${relatedBoundary}"`,
    "",
    `--${relatedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
    "",
    `--${alternativeBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(Buffer.from(email.text, "utf8")),
    `--${alternativeBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(Buffer.from(email.html, "utf8")),
    `--${alternativeBoundary}--`,
    ...(logo
      ? [
          `--${relatedBoundary}`,
          'Content-Type: image/png; name="organization-logo.png"',
          "Content-Transfer-Encoding: base64",
          "Content-ID: <servicebuddy-business-logo>",
          'Content-Disposition: inline; filename="organization-logo.png"',
          "",
          base64Lines(logo),
        ]
      : []),
    `--${relatedBoundary}--`,
    "",
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

/** Delivery failure never rejects a successfully captured website lead. */
export async function sendWebsiteLeadAcknowledgement(
  input: {
    organizationId: string;
    recipientEmail?: string;
    firstName?: string;
    customerName?: string;
    project?: string;
    subject?: string;
    body?: string;
    emailFormat?: "text" | "branded";
  },
  fetcher: typeof fetch = fetch,
): Promise<LeadEmailResult> {
  const attemptedAt = new Date().toISOString();
  if (!input.recipientEmail)
    return { status: "skipped", attemptedAt, detail: "No email address" };
  if (!googleMailConfigured()) return { status: "not_configured", attemptedAt };

  let attemptedSend = false;
  try {
    const [accessToken, logo, businessConfig, fromEmail] = await Promise.all([
      gmailAccessTokenForOrganization(input.organizationId, fetcher),
      getBusinessLogoBytes(input.organizationId),
      getBusinessConfigForOrganization(input.organizationId),
      googleMailAddressForOrganization(input.organizationId),
    ]);
    const business = {
      name: businessConfig.profile.name,
      website: businessConfig.profile.website,
      email: businessConfig.profile.email || fromEmail || "",
      phone: businessConfig.profile.phone,
    };
    if (!fromEmail)
      return {
        status: "not_configured",
        attemptedAt,
        detail: "Company mailbox is not connected",
      };
    const raw = leadAcknowledgementRaw(
      input.recipientEmail,
      input.firstName || "",
      logo,
      {
        business,
        fromEmail,
        communications: businessConfig.communications,
        project: input.project,
        customerName: input.customerName,
        subject: input.subject,
        body: input.body,
        emailFormat: input.emailFormat,
      },
    );
    attemptedSend = true;
    const response = await fetcher(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok)
      return {
        status: response.status >= 500 ? "unknown" : "failed",
        attemptedAt,
        detail: `Gmail returned HTTP ${response.status}`,
      };
    const result = await response.json().catch(() => null);
    return {
      status: "sent",
      attemptedAt,
      googleMessageId: typeof result?.id === "string" ? result.id : undefined,
    };
  } catch (error) {
    if (error instanceof HttpError && error.status === 409)
      return { status: "not_configured", attemptedAt };
    return {
      status: attemptedSend ? "unknown" : "failed",
      attemptedAt,
      detail: attemptedSend
        ? "Delivery could not be confirmed"
        : "Could not prepare email",
    };
  }
}
