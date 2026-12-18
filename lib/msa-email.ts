import "server-only";
import { sendWorkflowEmail } from "./workflows/workflow-email";

export async function sendMsaEmail(input: {
  organizationId: string;
  to: string;
  subject: string;
  message: string;
  portalUrl?: string;
  pdf?: Uint8Array;
}) {
  const result = await sendWorkflowEmail({
    organizationId: input.organizationId,
    recipient: input.to,
    subject: input.subject,
    body: input.message,
    action: input.portalUrl
      ? { label: "Review and sign agreement", url: input.portalUrl }
      : undefined,
    agreementPdf: input.pdf,
    idempotencyKey: crypto.randomUUID(),
  });
  return result.messageId || "";
}
