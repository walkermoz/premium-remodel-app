import {
  apiError,
  appOrigin,
  checkOrigin,
  limitAttempts,
  requireUser,
} from "@/lib/auth";
import {
  createAgreementPacket,
  markAgreementSignerNotified,
} from "@/lib/agreement-packets";
import { recordAuditEvent } from "@/lib/audit-server";
import { getBusinessConfig } from "@/lib/business-config";
import { requireOrganizationCapability } from "@/lib/organization-permissions";
import { supabaseAdmin } from "@/lib/supabase/server";
import { sendWorkflowEmail } from "@/lib/workflows/workflow-email";
import { renderCommunicationTemplate } from "@/lib/communications-settings";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await requireUser();
    await requireOrganizationCapability(user, "agreements.manage");
    const result = await supabaseAdmin()
      .from("remodel_agreement_packets")
      .select(
        "id,template_id,template_version,project_id,contact_id,status,template_snapshot,created_at,sent_at,completed_at",
      )
      .eq("organization_id", user.organizationId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (result.error) throw result.error;
    const packetIds = (result.data || []).map((packet) => packet.id);
    const signers = packetIds.length
      ? await supabaseAdmin()
          .from("remodel_agreement_signers")
          .select(
            "packet_id,role_id,role_label,party_type,signing_order,name,email,status,signed_at,viewed_at",
          )
          .eq("organization_id", user.organizationId)
          .in("packet_id", packetIds)
          .order("signing_order")
          .limit(5000)
      : { data: [], error: null };
    if (signers.error) throw signers.error;
    const signersByPacket = new Map<string, typeof signers.data>();
    for (const signer of signers.data || []) {
      const current = signersByPacket.get(signer.packet_id) || [];
      current.push(signer);
      signersByPacket.set(signer.packet_id, current);
    }
    return Response.json(
      {
        packets: (result.data || []).map((packet) => ({
          ...packet,
          signers: signersByPacket.get(packet.id) || [],
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireOrganizationCapability(user, "agreements.manage");
    await limitAttempts(`agreement-packet:${user.id}`, 30);
    const [packet, business] = await Promise.all([
      createAgreementPacket(user, await request.json()),
      getBusinessConfig(user),
    ]);
    const origin = appOrigin(request);
    const delivery: Array<{
      signerId: string;
      email: string;
      status: "sent" | "failed" | "ready";
      detail?: string;
      signingUrl: string;
    }> = [];
    for (const signer of packet.firstSigners) {
      const signingUrl = `${origin}/agreement/${encodeURIComponent(signer.token)}`;
      if (packet.deliveryMode === "onsite") {
        delivery.push({
          signerId: signer.id,
          email: signer.email,
          status: "ready",
          signingUrl,
        });
        continue;
      }
      try {
        const values = {
          "business.name": business.profile.name,
          "recipient.name": signer.name,
          "recipient.firstName": signer.name.trim().split(/\s+/)[0] || "there",
          "paperwork.name": packet.name,
        };
        await sendWorkflowEmail({
          organizationId: user.organizationId,
          recipient: signer.email,
          subject: renderCommunicationTemplate(
            business.communications.paperworkSubjectTemplate,
            values,
          ),
          body: renderCommunicationTemplate(
            business.communications.paperworkBodyTemplate,
            values,
          ),
          presentation:
            business.communications.defaultEmailFormat === "text"
              ? "plain"
              : "business",
          action: {
            label: "Review and sign agreement",
            url: signingUrl,
            note: "This private link is valid for 30 days. Please do not forward it.",
          },
          idempotencyKey: `agreement:${packet.id}:signer:${signer.id}`,
        });
        await markAgreementSignerNotified(user.organizationId, signer.id);
        delivery.push({
          signerId: signer.id,
          email: signer.email,
          status: "sent",
          signingUrl,
        });
      } catch (cause) {
        delivery.push({
          signerId: signer.id,
          email: signer.email,
          status: "failed",
          detail:
            cause instanceof Error ? cause.message : "Email delivery failed.",
          signingUrl,
        });
      }
    }
    await recordAuditEvent(user, {
      action: "created",
      entityKind: "agreement_packet",
      entityId: packet.id,
      subject: "Agreement packet",
      afterData: {
        status: packet.status,
        signerCount: packet.firstSigners.length,
        deliveryMode: packet.deliveryMode,
        delivered: delivery.filter((item) => item.status === "sent").length,
      },
    });
    return Response.json({ ...packet, delivery }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
