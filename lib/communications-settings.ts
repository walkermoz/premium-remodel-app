import { z } from "zod";

export const communicationVariables = [
  "business.name",
  "customer.name",
  "customer.firstName",
  "recipient.name",
  "recipient.firstName",
  "quote.name",
  "sender.firstName",
  "paperwork.name",
  "project.type",
] as const;
export type CommunicationValues = Partial<
  Record<(typeof communicationVariables)[number], string>
>;
export const communicationTemplateVariables = {
  portal: ["business.name"],
  quote: [
    "business.name",
    "customer.name",
    "customer.firstName",
    "quote.name",
    "sender.firstName",
  ],
  paperwork: [
    "business.name",
    "recipient.name",
    "recipient.firstName",
    "paperwork.name",
  ],
  lead: [
    "business.name",
    "customer.name",
    "customer.firstName",
    "project.type",
  ],
} as const;
const template = (
  limit: number,
  purpose: keyof typeof communicationTemplateVariables,
) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine(
      (value) => {
        const tokens = [...value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)];
        return (
          !value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, "").match(/\{\{|\}\}/) &&
          tokens.every((match) =>
            (
              communicationTemplateVariables[purpose] as readonly string[]
            ).includes(match[1]),
          )
        );
      },
      `Use supported ${purpose} variables: ${communicationTemplateVariables[purpose].map((key) => `{{${key}}}`).join(", ")}.`,
    );
export const communicationsDefaults = {
  defaultEmailFormat: "branded" as const,
  plainSignature: "",
  portalSubjectTemplate: "Your {{business.name}} client portal link",
  portalBodyTemplate:
    "Use the private link below to open your {{business.name}} client portal. If you did not request this link, you can ignore this email.",
  quoteSubjectTemplate: "Quote for {{quote.name}}",
  quoteBodyTemplate:
    "Hi {{customer.firstName}},\n\nI’ve attached your quote for {{quote.name}}. You can review it using the private portal link below.\n\nPlease reply with any questions.\n\nThanks,\n{{sender.firstName}} from {{business.name}}",
  paperworkSubjectTemplate: "Paperwork to complete: {{paperwork.name}}",
  paperworkBodyTemplate:
    "Hello {{recipient.name}},\n\nYour {{paperwork.name}} is ready to review and complete. Use the private link below to open your paperwork.",
  leadSubjectTemplate: "We received your project request",
  leadBodyTemplate:
    "Hi {{customer.firstName}},\n\nThanks for reaching out to {{business.name}}. We received your project request and will review the details before following up about next steps.\n\nIf there is anything else we should know, you can reply directly to this email.\n\nThanks,\n{{business.name}} Team",
  leadSmsTemplate:
    "{{business.name}}: We received your {{project.type}} request. A member of our team will be in touch soon to schedule a visit. STOP to opt out; HELP for help.",
};
export const premiumCommunicationsDefaults = {
  ...communicationsDefaults,
  leadSubjectTemplate: "We received your remodel request",
  leadBodyTemplate: communicationsDefaults.leadBodyTemplate.replace(
    "project request",
    "remodel request",
  ),
};
export const communicationsSettingsSchema = z.object({
  defaultEmailFormat: z.enum(["branded", "text"]).default("branded"),
  plainSignature: z.string().trim().max(2000).default(""),
  portalSubjectTemplate: template(180, "portal")
    .refine(
      (value) => !/[\r\n\x00-\x1f\x7f]/.test(value),
      "Use a single-line email subject.",
    )
    .default(communicationsDefaults.portalSubjectTemplate),
  portalBodyTemplate: template(5000, "portal").default(
    communicationsDefaults.portalBodyTemplate,
  ),
  quoteSubjectTemplate: template(180, "quote")
    .refine(
      (value) => !/[\r\n\x00-\x1f\x7f]/.test(value),
      "Use a single-line email subject.",
    )
    .default(communicationsDefaults.quoteSubjectTemplate),
  quoteBodyTemplate: template(5000, "quote").default(
    communicationsDefaults.quoteBodyTemplate,
  ),
  paperworkSubjectTemplate: template(180, "paperwork")
    .refine(
      (value) => !/[\r\n\x00-\x1f\x7f]/.test(value),
      "Use a single-line email subject.",
    )
    .default(communicationsDefaults.paperworkSubjectTemplate),
  paperworkBodyTemplate: template(5000, "paperwork").default(
    communicationsDefaults.paperworkBodyTemplate,
  ),
  leadSubjectTemplate: template(180, "lead")
    .refine(
      (value) => !/[\r\n\x00-\x1f\x7f]/.test(value),
      "Use a single-line email subject.",
    )
    .default(communicationsDefaults.leadSubjectTemplate),
  leadBodyTemplate: template(5000, "lead").default(
    communicationsDefaults.leadBodyTemplate,
  ),
  leadSmsTemplate: template(1600, "lead").default(
    communicationsDefaults.leadSmsTemplate,
  ),
});
export type CommunicationsSettings = z.infer<
  typeof communicationsSettingsSchema
>;

/** Plain text only. Substituted values are never interpreted as templates or HTML. */
export function renderCommunicationTemplate(
  template: string,
  values: CommunicationValues,
) {
  return template.replace(
    /\{\{\s*([^{}]+?)\s*\}\}/g,
    (_, key: string) => values[key as keyof CommunicationValues] || "",
  );
}

/** Workflows own a saved copy after creation; edits there remain authoritative. */
export function leadWorkflowTemplate(template: string) {
  const paths: Record<string, string> = {
    "business.name": "organization.name",
    "customer.name": "event.payload.name",
    "customer.firstName": "event.payload.firstName",
    "project.type": "event.payload.project",
  };
  return template.replace(
    /\{\{\s*([^{}]+?)\s*\}\}/g,
    (_, key: string) => `{{${paths[key] || key}}}`,
  );
}

/** Bind untouched built-in acknowledgement nodes to current company settings.
 * A user's edited node remains an explicit snapshot, even if the binding flag survives an older editor. */
export function resolveLeadWorkflowMessage(
  node: { id: string; config: Record<string, unknown> },
  settings: CommunicationsSettings,
  channel: "email" | "sms",
) {
  const config = node.config;
  const baseline = config.templateDefaults as
    { subject?: string; body?: string; presentation?: string } | undefined;
  const unchangedBound =
    config.templateSource === "business-settings" &&
    baseline &&
    config.body === baseline.body &&
    (channel === "sms" ||
      (config.subject === baseline.subject &&
        config.presentation === baseline.presentation));
  const unchangedLegacy =
    config.templateSource !== "custom" &&
    node.id ===
      (channel === "email" ? "confirmation-email" : "confirmation-sms") &&
    [communicationsDefaults, premiumCommunicationsDefaults].some(
      (defaults) =>
        config.body ===
          leadWorkflowTemplate(
            channel === "email"
              ? defaults.leadBodyTemplate
              : defaults.leadSmsTemplate,
          ) &&
        (channel === "sms" ||
          (config.subject === defaults.leadSubjectTemplate &&
            config.presentation === "business")),
    );
  if (!unchangedBound && !unchangedLegacy)
    return {
      usesBusinessDefaults: false,
      subject: String(config.subject || ""),
      body: String(config.body || ""),
      presentation:
        config.presentation === "business"
          ? ("business" as const)
          : ("plain" as const),
    };
  return {
    usesBusinessDefaults: true,
    subject: leadWorkflowTemplate(settings.leadSubjectTemplate),
    body: leadWorkflowTemplate(
      channel === "email"
        ? settings.leadBodyTemplate
        : settings.leadSmsTemplate,
    ),
    presentation:
      settings.defaultEmailFormat === "text"
        ? ("plain" as const)
        : ("business" as const),
  };
}

export function plainSignatureFallback(
  signature: { html: string; text: string },
  fallback: string,
) {
  return signature.html || signature.text
    ? signature
    : { html: "", text: fallback.trim() };
}

export function appendPlainSignature(body: string, signature: string) {
  const value = signature.trim();
  return !value || body.trimEnd().endsWith(value)
    ? body
    : `${body.trimEnd()}\n\n${value}`;
}
