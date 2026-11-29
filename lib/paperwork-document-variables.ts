import type { AgreementField } from "./agreement-template-schema";
import {
  formatPaperworkCurrency,
  interpolatePaperwork,
} from "./paperwork-schema";

type DocumentTemplate = {
  generatedDocument?: unknown;
  sourceType?: unknown;
  paperwork?: { documentKind?: string };
  content?: { blocks: { text: string }[] } | null;
  fields?: AgreementField[];
  signerRoles?: { id: string; partyType: string }[];
  embeddedFieldIds?: unknown;
};

const fieldToken = /\{\{\s*fields\.([a-z][a-z0-9_-]{1,79})\s*\}\}/g;

export function referencedPaperworkFields(text: string) {
  return [...text.matchAll(fieldToken)].map((match) => match[1]);
}

/** Validate against the frozen quote snapshot, retaining tokens for single-pass rendering. */
export function preparePaperworkText(
  text: string,
  snapshot: Record<string, unknown>,
  fields: AgreementField[],
) {
  for (const id of referencedPaperworkFields(text)) {
    const field = fields.find((field) => field.id === id);
    if (!field) throw new Error(`Unknown document variable: fields.${id}.`);
    if (field.type === "signature")
      throw new Error("Use the signature field placement for signatures.");
  }
  interpolatePaperwork(text.replace(fieldToken, ""), snapshot);
  return text;
}

export function renderPaperworkText(
  text: string,
  fields: AgreementField[],
  values: ReadonlyMap<string, unknown>,
  snapshot: Record<string, unknown>,
) {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (token, key: string) => {
    if (!key.trim().startsWith("fields."))
      return interpolatePaperwork(token, snapshot);
    const id = key.trim().slice("fields.".length);
    const field = fields.find((field) => field.id === id);
    if (!field || field.type === "signature")
      throw new Error(`Invalid document variable: fields.${id}.`);
    const value = values.get(id);
    if (value === undefined || value === null || value === "")
      return field.signerRoleId ? "[Pending]" : "";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (field.type === "currency" && typeof value === "number")
      return formatPaperworkCurrency(value, snapshot);
    return String(value);
  });
}

/** Fields already rendered inside the document must not be repeated beside it or on an extra sheet. */
export function embeddedPaperworkFields(template: DocumentTemplate) {
  const ids = new Set<string>();
  const fields = template.fields || [];
  if (Array.isArray(template.embeddedFieldIds))
    for (const id of template.embeddedFieldIds)
      if (typeof id === "string") ids.add(id);
  const text = (template.content?.blocks || [])
    .map((block) => block.text)
    .join("\n");
  if (!Array.isArray(template.embeddedFieldIds))
    for (const id of referencedPaperworkFields(text)) ids.add(id);
  for (const field of fields) {
    if (
      !Array.isArray(template.embeddedFieldIds) &&
      field.bindingKey &&
      [...text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].some(
        (match) => match[1].trim() === field.bindingKey,
      )
    )
      ids.add(field.id);
    if (
      template.sourceType === "uploaded_pdf" &&
      [field.page, field.x, field.y, field.width, field.height].every(
        (value) => value !== null && value !== undefined,
      )
    )
      ids.add(field.id);
  }
  if (template.generatedDocument) {
    const kind = template.paperwork?.documentKind;
    if (kind === "premium_msa") {
      for (const id of [
        "customer_name",
        "project_address",
        "quote_total",
        "msa_payment_schedule",
        "msa_permits",
        "msa_exclusions",
        "msa_allowances",
        "msa_retainage",
        "msa_buildersrisk",
        "msa_siteaccess",
        "msa_plans",
        "staff_signature",
        "customer_signature",
      ])
        ids.add(id);
    } else if (kind === "current_quote") {
      for (const field of fields)
        if (
          ["contact.name", "quote.address", "quote.total"].includes(
            field.bindingKey || "",
          ) ||
          (field.type === "signature" &&
            template.signerRoles?.some(
              (role) =>
                role.id === field.signerRoleId && role.partyType === "customer",
            ))
        )
          ids.add(field.id);
    }
  }
  return ids;
}
