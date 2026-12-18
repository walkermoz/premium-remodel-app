import "server-only";
import { sendWorkflowEmail } from "./workflows/workflow-email";
import { renderCommunicationTemplate } from "./communications-settings";
import type { BusinessConfig } from "./business-config-schema";

export async function sendClientAccessEmail(input: {
  organizationId: string;
  email: string;
  url: string;
  business: BusinessConfig;
}) {
  const { profile, communications } = input.business;
  const values = { "business.name": profile.name };
  const subject = renderCommunicationTemplate(
    communications.portalSubjectTemplate,
    values,
  );
  const body = renderCommunicationTemplate(
    communications.portalBodyTemplate,
    values,
  );
  const { messageId } = await sendWorkflowEmail({
    organizationId: input.organizationId,
    recipient: input.email,
    subject,
    body,
    action: {
      label: "Open client portal",
      url: input.url,
      note: "This private link is valid for 30 days.",
    },
    idempotencyKey: crypto.randomUUID(),
  });
  return { messageId, subject, body };
}
