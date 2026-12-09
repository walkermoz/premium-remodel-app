import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { after } from "next/server";
import { apiError, HttpError, limitAttempts } from "@/lib/auth";
import { getWebsiteLeadAutomation } from "@/lib/automation-store";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { Contact, Lead } from "@/lib/types";
import { parseWebsiteLead } from "@/lib/website-lead-input";
import {
  loadIntakeCaptcha,
  verifyIntakeCaptcha,
} from "@/lib/workflows/intake-captcha.server";
import { stripIntakeCaptchaTokens } from "@/lib/workflows/intake-captcha";
import { websiteSmsConsentEvidence } from "@/lib/sms-consent";
import { getBusinessConfigForOrganization } from "@/lib/business-config";
import { readClientQuoteSource } from "@/lib/client-quote";
import { createWorkflowEvent } from "@/lib/workflows/events";
import { processWorkflowEvent } from "@/lib/workflows/engine";
import { requestsBackgroundLeadDelivery } from "@/lib/website-lead-delivery";
import { processWebsiteLeadDeliveries } from "@/lib/website-lead-delivery-store";
import {
  captureQuarantinedWebsiteLead,
  captureWebsiteLead,
  parseCapturedWebsiteLead,
  runCapturedLeadFollowups,
} from "@/lib/website-lead-intake";
import { quarantineRecord, screenWebsiteLead } from "@/lib/website-lead-spam";

export const runtime = "nodejs";
export const maxDuration = 60;

const productionOrigins = new Set([
  "https://premiumremodel.com",
  "https://www.premiumremodel.com",
  "https://plhi.vercel.app",
  "https://servicebuddy-ui.vercel.app",
]);
const previewOrigin =
  /^https:\/\/plhi(?:-[a-z0-9-]+)?-walkermozs-projects\.vercel\.app$/;
const dashboardPreviewOrigin =
  /^https:\/\/servicebuddy(?:-ui)?-[a-z0-9-]+-walkermozs-projects\.vercel\.app$/;

function allowedOrigin(origin: string) {
  return (
    productionOrigins.has(origin) ||
    previewOrigin.test(origin) ||
    dashboardPreviewOrigin.test(origin) ||
    (process.env.NODE_ENV !== "production" &&
      /^http:\/\/localhost:\d+$/.test(origin))
  );
}

function cors(response: Response, origin: string) {
  if (allowedOrigin(origin)) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function existingSubmission(
  organizationId: string,
  submissionId: string,
  expected: NonNullable<Lead["websiteSubmission"]>,
): Promise<boolean> {
  const admin = supabaseAdmin();
  const { data: leadRow, error: leadError } = await admin
    .from("remodel_records")
    .select("data")
    .eq("organization_id", organizationId)
    .eq("kind", "lead")
    .eq("id", submissionId)
    .maybeSingle();
  if (leadError) throw leadError;
  if (!leadRow) return false;
  const lead = leadRow.data as Lead;
  if (lead.websiteSubmission) {
    if (!isDeepStrictEqual(lead.websiteSubmission, expected))
      throw new HttpError(
        409,
        "Submission ID was already used for another lead.",
      );
    return true;
  }
  const { data: contactRow, error: contactError } = await admin
    .from("remodel_records")
    .select("data")
    .eq("organization_id", organizationId)
    .eq("kind", "contact")
    .eq("id", lead.contactId)
    .maybeSingle();
  if (contactError) throw contactError;
  const contact = contactRow?.data as Contact | undefined;
  if (
    !contact ||
    lead.name !== expected.name ||
    lead.project !== expected.project ||
    lead.projectDescription !== expected.description ||
    contact.email.toLowerCase() !== expected.email ||
    contact.phone !== expected.phone
  )
    throw new HttpError(
      409,
      "Submission ID was already used for another lead.",
    );
  return true;
}

export function OPTIONS(request: Request) {
  const origin = request.headers.get("origin") || "";
  if (!allowedOrigin(origin))
    return Response.json({ error: "Origin not allowed." }, { status: 403 });
  return cors(
    new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      },
    }),
    origin,
  );
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin") || "";
  if (!allowedOrigin(origin))
    return Response.json({ error: "Origin not allowed." }, { status: 403 });

  let response: Response;
  try {
    const rawInput = await request.json();
    const portalToken =
      rawInput &&
      typeof rawInput === "object" &&
      !Array.isArray(rawInput) &&
      typeof rawInput.client_portal_token === "string"
        ? rawInput.client_portal_token
        : "";
    const portalSource = portalToken
      ? await readClientQuoteSource(portalToken, { recordView: false })
      : null;
    if (portalToken && !portalSource)
      throw new HttpError(403, "This client portal link is no longer valid.");
    const organizationId =
      portalSource?.organizationId || process.env.SUPABASE_ORGANIZATION_ID;
    if (!organizationId || !z.uuid().safeParse(organizationId).success)
      throw new Error("Lead intake organization is not configured.");

    // Validate contact input before loading connections; transient CAPTCHA fields
    // are removed before constructing the saved submission and retry identity.
    parseWebsiteLead(rawInput);
    const captchaPolicies = portalSource
      ? []
      : await loadIntakeCaptcha(organizationId, "trigger.websiteFormSubmitted");
    const { data, otherSubmittedFields, leadAttribution } = parseWebsiteLead(
      stripIntakeCaptchaTokens(rawInput, captchaPolicies),
    );
    const business = await getBusinessConfigForOrganization(organizationId);
    const smsPolicyReady = Boolean(
      business.compliance.smsPolicyVersion &&
      business.compliance.privacyUrl &&
      business.compliance.termsUrl,
    );
    if (
      (data.sms_appointment_opt_in || data.sms_marketing_opt_in) &&
      !smsPolicyReady
    )
      throw new HttpError(
        400,
        "Text consent is not configured for this organization.",
      );
    const consentSource = (() => {
      try {
        return `${new URL(business.profile.website).hostname.replace(/^www\./, "")} consultation form`;
      } catch {
        return `${business.profile.name} client request form`;
      }
    })();
    const firstName =
      data.first_name ||
      (data.last_name ? "" : data.email || data.phone || "Website lead");
    const lastName = data.last_name || "";
    const name = `${firstName} ${lastName}`.trim();
    const email = data.email?.toLowerCase() || "";
    const phone = data.phone || "";
    const duplicateInput = {
      name,
      email,
      phone,
      zip: data.zip || "",
      address: data.address || "",
      project: data.project || "Project not specified",
      description: data.project_description || "",
      smsAppointmentOptIn: data.sms_appointment_opt_in,
      smsMarketingOptIn: data.sms_marketing_opt_in,
      otherSubmittedFields,
      ...(leadAttribution ? { leadAttribution } : {}),
    };
    if (
      data.submission_id &&
      (await existingSubmission(
        organizationId,
        data.submission_id,
        duplicateInput,
      ))
    )
      return cors(Response.json({ received: true, duplicate: true }), origin);
    const forwarded =
      request.headers.get("x-vercel-forwarded-for") ||
      request.headers.get("x-forwarded-for") ||
      "unknown";
    const ip = forwarded.split(",")[0].trim().slice(0, 80);
    const limits = [limitAttempts(`website-lead:ip:${ip}`, 12)];
    if (data.email)
      limits.push(
        limitAttempts(`website-lead:email:${data.email.toLowerCase()}`, 4),
      );
    await Promise.all(limits);

    // A validated signed client-portal link is a separate, existing intake flow.
    // Every new unsigned lead needs proof, regardless of the claimed Origin.
    // Exact duplicate receipts above perform no new writes and remain retryable
    // even after the original single-use CAPTCHA token has been consumed.
    if (!portalSource) {
      await verifyIntakeCaptcha({
        organizationId,
        policies: captchaPolicies,
        payload: rawInput,
        origin,
      });
    }

    const admin = supabaseAdmin();
    const automation = await getWebsiteLeadAutomation(organizationId);
    const now = new Date().toISOString();
    const contact: Contact = {
      id: randomUUID(),
      firstName,
      lastName,
      name,
      email,
      phone,
      zip: data.zip || "",
      address: data.address || "",
      source: automation.sourceLabel,
      createdAt: now,
      updatedAt: now,
    };
    const lead: Lead = {
      id: data.submission_id || randomUUID(),
      contactId: contact.id,
      name,
      project: duplicateInput.project,
      projectDescription: duplicateInput.description,
      websiteSubmission: duplicateInput,
      status: automation.initialStage,
      disposition: automation.initialDisposition,
      approvalState: "none",
      smsAppointmentOptIn: data.sms_appointment_opt_in,
      smsMarketingOptIn: data.sms_marketing_opt_in,
      ...(smsPolicyReady
        ? {
            smsConsentEvidence: websiteSmsConsentEvidence(
              {
                capturedAt: now,
                origin,
                appointment: data.sms_appointment_opt_in,
                marketing: data.sms_marketing_opt_in,
              },
              {
                source: consentSource,
                policyVersion: business.compliance.smsPolicyVersion,
                privacyUrl: business.compliance.privacyUrl,
                termsUrl: business.compliance.termsUrl,
              },
            ),
          }
        : {}),
      otherSubmittedFields,
      ...(leadAttribution ? { leadAttribution } : {}),
      source: automation.sourceLabel,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    if (!automation.sendAcknowledgement || !email)
      lead.emailAcknowledgement = {
        status: "skipped",
        attemptedAt: now,
        detail: automation.sendAcknowledgement
          ? "No email address"
          : "Disabled by automation",
      };
    if (
      !automation.sendSmsAcknowledgement ||
      !data.sms_appointment_opt_in ||
      !phone
    )
      lead.smsAcknowledgement = {
        status: "skipped",
        attemptedAt: now,
        detail: !automation.sendSmsAcknowledgement
          ? "Disabled by automation"
          : !data.sms_appointment_opt_in
            ? "Customer did not select appointment and project texts"
            : "No phone number",
      };
    const workflowEvent = createWorkflowEvent({
      organizationId,
      type: "website.form.submitted",
      objectType: "lead",
      objectId: lead.id,
      actor: { type: "contact", name: lead.name },
      occurredAt: lead.submittedAt || lead.createdAt,
      idempotencyKey: `website-form:${lead.id}`,
      payload: {
        firstName,
        lastName,
        name,
        email,
        phone,
        zip: data.zip || "",
        address: data.address || "",
        project: lead.project,
        description: lead.projectDescription,
        smsAppointmentOptIn: lead.smsAppointmentOptIn === true,
        smsMarketingOptIn: lead.smsMarketingOptIn === true,
        websiteSubmission: lead.websiteSubmission,
        smsConsentEvidence: lead.smsConsentEvidence,
        leadAttribution: lead.leadAttribution || null,
        otherSubmittedFields: lead.otherSubmittedFields || {},
      },
    });
    const backgroundDelivery = requestsBackgroundLeadDelivery({
      url: request.url,
      origin,
      organizationId,
      primaryOrganizationId: process.env.SUPABASE_ORGANIZATION_ID,
      fromPortal: Boolean(portalSource),
    });
    const deliveryPayload = backgroundDelivery
      ? {
          first_name: firstName,
          last_name: lastName,
          email,
          phone,
          zip: data.zip || "",
          address: data.address || "",
          project: lead.project,
          project_description: lead.projectDescription,
          sms_appointment_opt_in: data.sms_appointment_opt_in,
          sms_marketing_opt_in: data.sms_marketing_opt_in,
        }
      : undefined;
    // Spam screen. Client-portal submissions come from known customers and
    // are never screened. A quarantined lead is saved with disposition Spam and
    // its reasons, but no workflow (team alerts, Discord, customer email/SMS)
    // and no GoHighLevel copy runs. The submitter sees the normal success
    // response so bots learn nothing.
    const screen = portalSource
      ? null
      : screenWebsiteLead({
          firstName: data.first_name,
          lastName: data.last_name,
          email,
          phone,
          zip: data.zip,
          address: data.address,
          description: data.project_description,
          raw: rawInput,
          receivedAt: Date.parse(now),
        });
    if (screen?.quarantine) {
      const skipped = {
        status: "skipped" as const,
        attemptedAt: now,
        detail: "Quarantined as spam",
      };
      const quarantinedLead: Lead = {
        ...lead,
        disposition: "Spam",
        spamQuarantine: quarantineRecord(screen, now),
        emailAcknowledgement: skipped,
        smsAcknowledgement: skipped,
      };
      const quarantined = await captureQuarantinedWebsiteLead(
        {
          p_organization_id: organizationId,
          p_contact: contact,
          p_lead: quarantinedLead,
          p_match_existing: automation.matchExistingContacts,
        },
        async (name, args) => admin.rpc(name, args).single(),
      );
      if (quarantined.available) {
        if (quarantined.error) {
          if (
            data.submission_id &&
            quarantined.error.code === "23505" &&
            (await existingSubmission(
              organizationId,
              data.submission_id,
              duplicateInput,
            ))
          )
            return cors(
              Response.json({ received: true, duplicate: true }),
              origin,
            );
          throw quarantined.error;
        }
        console.warn(
          `Website lead ${lead.id} quarantined as spam: ${screen.signals
            .map((signal) => signal.code)
            .join(", ")}`,
        );
        // Same body a normal capture returns, so the website (and a bot)
        // cannot tell the difference.
        return cors(
          Response.json(
            {
              received: true,
              ...(backgroundDelivery ? { goHighLevelDelivery: "queued" } : {}),
            },
            { status: 201 },
          ),
          origin,
        );
      }
      // Fail open until the quarantine migration is applied.
      console.error(
        "Spam quarantine is not installed; processing the lead normally.",
      );
    }
    const { data: capture, error: captureError } = await captureWebsiteLead(
      {
        p_organization_id: organizationId,
        p_contact: contact,
        p_lead: lead,
        p_match_existing: automation.matchExistingContacts,
        p_event: workflowEvent,
      },
      deliveryPayload,
      async (name, args) => admin.rpc(name, args).single(),
    );
    if (captureError) {
      if (
        data.submission_id &&
        captureError.code === "23505" &&
        (await existingSubmission(
          organizationId,
          data.submission_id,
          duplicateInput,
        ))
      )
        return cors(Response.json({ received: true, duplicate: true }), origin);
      throw captureError;
    }
    const captured = parseCapturedWebsiteLead(capture);
    lead.contactId = captured.contactId;
    after(() =>
      runCapturedLeadFollowups(captured, {
        workflow: processWorkflowEvent,
        delivery: processWebsiteLeadDeliveries,
        report: (message) => console.error(message),
      }),
    );
    // This acknowledgement is only emitted after the atomic transaction has
    // committed the lead, workflow event and (for negotiated clients) copy job.
    const queued = captured.goHighLevelQueued === true;
    return cors(
      Response.json(
        {
          received: true,
          ...(queued ? { goHighLevelDelivery: "queued" } : {}),
        },
        { status: 201 },
      ),
      origin,
    );
  } catch (error) {
    response = apiError(error);
  }
  return cors(response, origin);
}
