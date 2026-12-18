import "server-only";
import { isActiveScopeItem } from "./scope-archive";
import { createHash } from "node:crypto";
import { z } from "zod";
import { msaPermitValues } from "./msa-permits";
import { HttpError, type WorkspaceUser } from "./auth";
import { supabaseAdmin } from "./supabase/server";
import { getBusinessConfigForOrganization } from "./business-config";
import { getBusinessLogoBytes } from "./business-logo";
import { buildQuotePdf } from "./quote-pdf";
import { fillQuotePdfAcceptance } from "./quote-pdf-acceptance";
import { signatureStrokesSchema } from "./quote-signature";
import { loadQuotePhotos } from "./quote-photos";
import { isValidClientQuoteSnapshot } from "./client-quote";
import {
  acceptedScopeSnapshot,
  msaPrefill,
  defaultMsaContractTerms,
  isMsaReviewPrompt,
} from "./msa-draft";
import { cancellationDeadline, easternDate } from "./msa-contract";
import { buildMsaPdf } from "./msa-pdf";
import type {
  MsaAgreement,
  MsaContractTerms,
  MsaSignature,
  Quote,
  ScopeItem,
} from "./types";
import type { AgreementField } from "./agreement-template-schema";
import type { PacketRow, SignerRow } from "./agreement-packets";
import type { LegalMsaTemplate } from "./legal-document-settings";

export function msaPaperworkDefaults(
  quote: Quote,
  items: ScopeItem[],
  legal?: LegalMsaTemplate | null,
) {
  const draft = msaPrefill(quote, items, legal);
  return {
    msa_payment_schedule: draft.paymentSchedule
      .map((step) => `${step.percent}% — ${step.milestone}`)
      .join("\n"),
    msa_permits: draft.permitResponsibility,
    ...Object.fromEntries(
      Object.entries(
        quote.msaContractTerms ||
          defaultMsaContractTerms(
            quote,
            acceptedScopeSnapshot(items, quote.category),
            legal,
          ),
      ).map(([key, value]) => [`msa_${key.toLowerCase()}`, value]),
    ),
  };
}

const permitSchema = z.enum(msaPermitValues);
type Recipient = {
  name: string;
  email: string;
  partyType: string;
  roleId: string;
};

function msaTerms(
  agreement: MsaAgreement,
  values: Record<string, unknown>,
  recipients: Recipient[],
) {
  const result = structuredClone(agreement);
  const scheduleText = String(values.msa_payment_schedule || "").trim();
  const steps = scheduleText
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      const match = line.match(
        /^\s*(\d+(?:\.\d+)?)\s*%\s*(?:[—–:-]\s*)?([^\s—–:-].*)$/,
      );
      if (!match)
        throw new HttpError(
          400,
          "Enter each payment milestone as a percentage followed by its description, for example 50% — Deposit.",
        );
      return {
        id: `payment-${index + 1}`,
        percent: Number(match[1]),
        milestone: match[2].trim(),
      };
    });
  if (
    !steps.length ||
    steps.length > 12 ||
    steps.some((step) => step.percent <= 0 || step.percent > 100) ||
    Math.abs(steps.reduce((sum, step) => sum + step.percent, 0) - 100) > 0.001
  )
    throw new HttpError(400, "Payment milestones must total 100%.");
  result.paymentSchedule = steps;
  const permits = permitSchema.safeParse(values.msa_permits);
  if (!permits.success)
    throw new HttpError(
      400,
      "Choose an existing permit-responsibility option from the MSA defaults.",
    );
  result.permitResponsibility = permits.data;
  const terms = {} as MsaContractTerms;
  for (const key of [
    "exclusions",
    "allowances",
    "retainage",
    "buildersRisk",
    "siteAccess",
    "plans",
  ] as const) {
    const value = String(values[`msa_${key.toLowerCase()}`] || "").trim();
    if (!value || isMsaReviewPrompt(value))
      throw new HttpError(
        400,
        key === "allowances"
          ? "Open MSA Edit details and complete Selections and allowances with the actual allowance terms before saving."
          : `Review the MSA ${key} before saving this paperwork.`,
      );
    terms[key] = value;
  }
  result.terms = terms;
  const owner = recipients.find(
    (recipient) => recipient.partyType === "customer",
  );
  const staff = recipients.find((recipient) => recipient.partyType === "staff");
  if (!owner || !staff)
    throw new HttpError(
      400,
      "The MSA needs a company representative and customer recipient.",
    );
  result.owner = owner.name;
  result.ownerEmail = owner.email;
  result.staffSignature = {
    name: staff.name,
    signedAt: "",
    signatureStrokes: [],
  };
  result.termsSha256 = createHash("sha256")
    .update(JSON.stringify({ ...result, termsSha256: undefined }))
    .digest("hex");
  return result;
}

/** Keep the displayed variables and source PDF on the same signed quote revision. */
export async function paperworkQuoteSource(
  user: WorkspaceUser,
  quote: Quote,
  items: ScopeItem[],
) {
  if (!quote.quoteAcceptance) return { quote, items };
  const row = await supabaseAdmin()
    .from("remodel_client_links")
    .select("quote_snapshot")
    .eq("organization_id", user.organizationId)
    .eq("id", quote.quoteAcceptance.linkId)
    .single();
  if (row.error || !isValidClientQuoteSnapshot(row.data?.quote_snapshot))
    throw new HttpError(
      409,
      "The signed quote snapshot is unavailable. Keep its original signed document.",
    );
  const frozen = row.data.quote_snapshot;
  if (
    frozen.quote.id !== quote.id ||
    frozen.items.some((item: ScopeItem) => item.projectId !== quote.id)
  )
    throw new HttpError(
      409,
      "The signed quote snapshot does not match this quote.",
    );
  const pdfQuote = {
    ...frozen.quote,
    quoteAcceptance: quote.quoteAcceptance,
    quoteAcceptedAt: quote.quoteAcceptedAt,
  };
  return { quote: pdfQuote as Quote, items: frozen.items as ScopeItem[] };
}

export async function captureBuiltinDocument(
  user: WorkspaceUser,
  kind: string,
  quote: Quote,
  items: ScopeItem[],
  values: Record<string, unknown>,
  recipients: Recipient[],
) {
  if (kind === "custom") return undefined;
  items = items.filter(isActiveScopeItem);
  if (!items.length)
    throw new HttpError(400, "Add quote items before preparing this document.");
  if (kind === "current_quote") {
    const business = await getBusinessConfigForOrganization(
      user.organizationId,
    );
    const [logo, photos] = await Promise.all([
      getBusinessLogoBytes(user.organizationId),
      loadQuotePhotos(quote, user.organizationId),
    ]);
    const bytes = await buildQuotePdf(
      quote,
      items,
      logo,
      photos,
      { ...business.profile, regional: business.regional },
      {
        paymentTerms: business.quotePreferences.paymentTerms,
        showLineItemPrices:
          business.quotePreferences.showCustomerLineItemPrices,
      },
    );
    if (bytes.length > 20 * 1024 * 1024)
      throw new HttpError(
        400,
        "This quote PDF is too large for paperwork. Reduce its photos first.",
      );
    return {
      kind,
      pdfBase64: Buffer.from(bytes).toString("base64"),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  }
  const registered = await supabaseAdmin()
    .from("remodel_agreement_templates")
    .select("id")
    .eq("organization_id", user.organizationId)
    .eq("template_key", "premium_remodel_master_services_agreement")
    .maybeSingle();
  if (registered.error) throw registered.error;
  if (!registered.data)
    throw new HttpError(
      403,
      "This organization does not have the existing Premium Remodel MSA.",
    );
  const business = await getBusinessConfigForOrganization(user.organizationId);
  const legalTemplate = business.legalDocuments.msa;
  if (!legalTemplate)
    throw new HttpError(
      409,
      "Configure this organization’s MSA before preparing a new agreement.",
    );
  const scope = acceptedScopeSnapshot(items, quote.category);
  const price = items.reduce((sum, item) => sum + item.estimate, 0);
  if (!quote.address.trim() || !Number.isFinite(price) || price <= 0)
    throw new HttpError(
      400,
      "Add the project address and verify its quote price before preparing the MSA.",
    );
  const agreement: MsaAgreement = {
    version: 1,
    status: "prepared",
    owner: quote.client,
    ownerEmail: quote.clientEmail || "",
    ownerPhone: quote.clientPhone || "",
    projectName: quote.name,
    address: quote.address,
    quoteNumber: quote.quoteNumber || "",
    price,
    scope,
    paymentSchedule: [],
    permitResponsibility: "Owner obtains and pays",
    terms: {} as MsaContractTerms,
    generalTerms: structuredClone(legalTemplate.generalTerms),
    legalTemplate: structuredClone(legalTemplate),
    invoiceNumberPrefix: business.legalDocuments.invoice.numberPrefix,
    invoiceNumber: `${business.legalDocuments.invoice.numberPrefix}${quote.quoteNumber || quote.id.slice(0, 8).toUpperCase()}`,
    estimatedStart: quote.startDate,
    estimatedCompletion: quote.endDate,
    termsSha256: "",
    staffUserId: user.id,
    staffSignature: { name: user.name, signedAt: "", signatureStrokes: [] },
  };
  return { kind, agreement: msaTerms(agreement, values, recipients) };
}

export function reviseBuiltinDocument(
  document: Record<string, unknown> | undefined,
  values: Record<string, unknown>,
  recipients: Recipient[],
) {
  if (document?.kind !== "premium_msa") return document;
  return {
    ...document,
    agreement: msaTerms(document.agreement as MsaAgreement, values, recipients),
  };
}

export async function renderBuiltinDocument(
  packet: PacketRow,
  signers: SignerRow[],
  values: Map<string, unknown>,
) {
  const source = packet.data_snapshot.builtinDocument as
    Record<string, unknown> | undefined;
  if (!source)
    throw new HttpError(404, "The frozen source document is unavailable.");
  if (source.kind === "current_quote") {
    const bytes = Buffer.from(String(source.pdfBase64 || ""), "base64");
    if (createHash("sha256").update(bytes).digest("hex") !== source.sha256)
      throw new HttpError(
        409,
        "The frozen quote PDF failed its integrity check.",
      );
    const signer = signers.find(
      (s) => s.party_type === "customer" && s.status === "signed",
    );
    if (!signer?.signed_at) return bytes;
    const field = (packet.template_snapshot.fields as AgreementField[]).find(
      (f) => f.type === "signature" && f.signerRoleId === signer.role_id,
    );
    const evidence = field
      ? (values.get(field.id) as Record<string, unknown> | undefined)
      : undefined;
    if (!evidence)
      throw new HttpError(409, "The quote signature evidence is unavailable.");
    return fillQuotePdfAcceptance(
      bytes,
      {
        signedName: String(evidence.signedName || signer.name),
        signatureMethod:
          evidence.signatureMethod === "typed" ? "typed" : "drawn",
        signatureStrokes: signatureStrokesSchema.parse(
          evidence.signatureStrokes,
        ),
        signedAt: signer.signed_at,
      },
      packet.data_snapshot.regional as
        { locale?: string; timezone?: string } | undefined,
    );
  }
  if (source.kind !== "premium_msa")
    throw new HttpError(409, "Unsupported paperwork document.");
  const agreement = structuredClone(source.agreement) as MsaAgreement;
  const fields = packet.template_snapshot.fields as AgreementField[];
  for (const signer of signers.filter((s) => s.status === "signed")) {
    const field = fields.find(
      (f) => f.type === "signature" && f.signerRoleId === signer.role_id,
    );
    const evidence = field
      ? (values.get(field.id) as Record<string, unknown> | undefined)
      : undefined;
    if (!evidence || !signer.signed_at) continue;
    const signature: MsaSignature = {
      name: signer.name,
      signedAt: signer.signed_at,
      signatureMethod:
        evidence.signatureMethod as MsaSignature["signatureMethod"],
      signatureStrokes:
        evidence.signatureStrokes as MsaSignature["signatureStrokes"],
    };
    if (signer.party_type === "staff") agreement.staffSignature = signature;
    if (signer.party_type === "customer") {
      agreement.customerSignature = signature;
      const recorded = signer.signature_evidence || {};
      agreement.transactionDate =
        typeof recorded.transactionDate === "string"
          ? recorded.transactionDate
          : easternDate(signer.signed_at);
      agreement.cancellationDeadline =
        typeof recorded.cancellationDeadline === "string"
          ? recorded.cancellationDeadline
          : cancellationDeadline(agreement.transactionDate);
      agreement.status = "signed";
    }
  }
  agreement.scope = agreement.scope.filter(
    (item) => item.customerVisible !== false,
  );
  return buildMsaPdf(agreement);
}
