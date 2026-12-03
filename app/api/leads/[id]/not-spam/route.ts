import { after } from "next/server";
import { apiError, checkOrigin, HttpError, requireUser } from "@/lib/auth";
import { findLeadRecord, updateLeadRecord } from "@/lib/lead-records";
import { isQuarantinedSpam, notSpamRestorePatch } from "@/lib/leads";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { Contact } from "@/lib/types";
import { enqueueWorkflowEvent } from "@/lib/workflows/events";
import { processWorkflowEvent } from "@/lib/workflows/engine";
import { requireWorkspaceTabs } from "@/lib/workspace-tab-access-server";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Staff "Not spam" action for a lead the website spam screen quarantined.
 * Restores it to Active / New and runs the normal website-lead workflow once
 * (same event type and idempotency key intake would have used), so team
 * alerts and the usual acknowledgement rules apply exactly as for a new lead.
 * The GoHighLevel copy is not replayed.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireWorkspaceTabs(user, "Leads");
    if (user.group === "doorknocker")
      throw new HttpError(403, "You cannot review website spam.");
    const { id } = await context.params;
    const current = await findLeadRecord(user.organizationId, id);
    if (!current) throw new HttpError(404, "Lead not found.");
    if (!isQuarantinedSpam(current))
      throw new HttpError(409, "This lead is not in the spam quarantine.");

    const now = new Date().toISOString();
    const lead = await updateLeadRecord(
      user,
      current,
      notSpamRestorePatch(current, { id: user.id, name: user.name }, now),
    );

    const { data: contactRow, error: contactError } = await supabaseAdmin()
      .from("remodel_records")
      .select("data")
      .eq("organization_id", user.organizationId)
      .eq("kind", "contact")
      .eq("id", lead.contactId)
      .maybeSingle();
    if (contactError) throw contactError;
    const contact = (contactRow?.data || null) as Contact | null;
    const submission = lead.websiteSubmission;
    const queued = await enqueueWorkflowEvent({
      organizationId: user.organizationId,
      type: "website.form.submitted",
      objectType: "lead",
      objectId: lead.id,
      ...(contact ? { contactId: contact.id } : {}),
      actor: { type: "user", id: user.id, name: user.name },
      occurredAt: now,
      idempotencyKey: `website-form:${lead.id}`,
      payload: {
        firstName: contact?.firstName || lead.name,
        lastName: contact?.lastName || "",
        name: lead.name,
        email: contact?.email || submission?.email || "",
        phone: contact?.phone || submission?.phone || "",
        zip: contact?.zip || submission?.zip || "",
        address: contact?.address || submission?.address || "",
        project: lead.project,
        description: lead.projectDescription,
        smsAppointmentOptIn: lead.smsAppointmentOptIn === true,
        smsMarketingOptIn: lead.smsMarketingOptIn === true,
        websiteSubmission: submission,
        smsConsentEvidence: lead.smsConsentEvidence,
        leadAttribution: lead.leadAttribution || null,
        otherSubmittedFields: lead.otherSubmittedFields || {},
        restoredFromSpam: true,
      },
    });
    if (queued.created)
      after(async () => {
        try {
          await processWorkflowEvent(queued.event.id);
        } catch {
          console.error("Restored lead workflow remains queued for recovery.");
        }
      });
    return Response.json(
      { lead, workflowQueued: queued.created },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
