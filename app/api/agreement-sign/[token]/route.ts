import {
  agreementSigningIpHash,
  markAgreementSignerNotified,
  readAgreementSigningSession,
  signAgreementPacket,
} from "@/lib/agreement-packets";
import {
  apiError,
  appOrigin,
  checkOrigin,
  limitAttempts,
  requireUser,
} from "@/lib/auth";
import { z } from "zod";
import { sendWorkflowEmail } from "@/lib/workflows/workflow-email";
import { getBusinessConfigForOrganization } from "@/lib/business-config";
import { renderCommunicationTemplate } from "@/lib/communications-settings";
import {
  paperworkCustomerPortalPath,
  requirePaperworkSender,
  startPaperwork,
} from "@/lib/paperwork";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    await limitAttempts(`agreement-sign-read:${token}`, 120);
    return Response.json(await readAgreementSigningSession(token), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    await limitAttempts(`agreement-sign-write:${token}`, 12);
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
    const raw = await request.json();
    const intent = z
      .object({ sendToPortal: z.object({ notify: z.boolean() }).optional() })
      .parse(raw);
    if (intent.sendToPortal) checkOrigin(request);
    const operator = intent.sendToPortal ? await requireUser() : null;
    const sender = operator
      ? await requirePaperworkSender(operator, token)
      : null;
    const result = await signAgreementPacket(token, raw, {
      ipHash: agreementSigningIpHash(ip),
      userAgent: request.headers.get("user-agent")?.slice(0, 300),
    });
    if (sender && operator && intent.sendToPortal) {
      try {
        const delivery = await startPaperwork(
          operator,
          sender.session.packetId,
          "portal",
          intent.sendToPortal.notify,
          appOrigin(request),
        );
        return Response.json({
          completed: result.completed,
          senderDelivery: delivery,
        });
      } catch {
        return Response.json({
          completed: result.completed,
          senderDelivery: {
            published: false,
            delivery: "failed",
            error:
              "Your signature was saved, but the document could not be sent. Try sending again.",
          },
        });
      }
    }
    let nextSigningUrl: string | undefined;
    if (!result.completed && result.nextSigner) {
      const origin = new URL(request.url).origin;
      const signingUrl = `${origin}/agreement/${encodeURIComponent(result.nextSigner.token)}`;
      if (result.deliveryMode === "onsite") {
        const operator = await requireUser().catch(() => null);
        if (operator?.organizationId === result.organizationId)
          nextSigningUrl = signingUrl;
      } else if (result.notifyNext) {
        try {
          const business = await getBusinessConfigForOrganization(
            result.organizationId,
          );
          const values = {
            "business.name": business.profile.name,
            "recipient.name": result.nextSigner.name,
            "recipient.firstName":
              result.nextSigner.name.trim().split(/\s+/)[0] || "there",
            "paperwork.name": result.agreementName,
          };
          const portalPath = result.portalPublished
            ? await paperworkCustomerPortalPath(
                result.organizationId,
                result.packetId,
                result.nextSigner.id,
              )
            : null;
          await sendWorkflowEmail({
            organizationId: result.organizationId,
            recipient: result.nextSigner.email,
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
              url: portalPath ? `${origin}${portalPath}` : signingUrl,
              note: "This private link is valid for 30 days. Please do not forward it.",
            },
            idempotencyKey: `agreement:${result.packetId}:signer:${result.nextSigner.id}`,
          });
          await markAgreementSignerNotified(
            result.organizationId,
            result.nextSigner.id,
          );
        } catch {
          // The next signer can still receive the private link from the sender;
          // the completed signature must never be rolled back for mail failure.
        }
      }
    }
    return Response.json({
      completed: result.completed,
      alreadySigned: "alreadySigned" in result && result.alreadySigned,
      nextSigningUrl,
    });
  } catch (error) {
    return apiError(error);
  }
}
