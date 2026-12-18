import { isActiveScopeItem } from "./scope-archive";
import {
  originalMsaDefaultTerms,
  defaultLegalDocumentSettings,
  legalMsaPaymentSchedule,
  type LegalMsaTemplate,
} from "./legal-document-settings";
import type {
  AcceptedScopeItem,
  MsaContractTerms,
  MsaPaymentStep,
  MsaPermitResponsibility,
  Project,
  Quote,
  ScopeItem,
} from "./types";

export function acceptedScopeSnapshot(
  items: Array<{
    title: string;
    details?: string;
    sectionName?: string;
    estimate: number;
    position?: number;
    customerVisible?: boolean;
    archived?: boolean;
  }>,
  category: string,
): AcceptedScopeItem[] {
  return [...items]
    .filter(isActiveScopeItem)
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
    .map((item) => ({
      section: item.sectionName?.trim() || category || "General scope",
      title: item.title.trim(),
      details: item.details?.trim() || "",
      amount: item.estimate,
      ...(item.customerVisible === false ? { customerVisible: false } : {}),
    }));
}

export const defaultMsaPermitResponsibility: MsaPermitResponsibility =
  "Owner obtains and pays";
export const defaultMsaExclusions = originalMsaDefaultTerms.exclusions;
export const defaultMsaAllowances = originalMsaDefaultTerms.allowances;
export const defaultMsaRetainage = originalMsaDefaultTerms.retainage;
export const defaultMsaBuildersRisk = originalMsaDefaultTerms.buildersRisk;
export const defaultMsaSiteAccess = originalMsaDefaultTerms.siteAccess;
export const defaultMsaPlans = originalMsaDefaultTerms.plans;
export const defaultMsaDepositCollection =
  "After the owner signs the MSA, make the deposit payable online through Stripe or by offline check. Record payment before work begins; payment is not required at the moment of signing.";
export const msaCancellationAddress = defaultLegalDocumentSettings(
  true,
).msa!.cancellationRecipient.replace(/\n/g, ", ");

export const msaExclusionsReviewPrompt =
  "Review exclusions stated in the accepted quote; no additional exclusions are added by default.";
export const msaAllowancesReviewPrompt =
  "Review the allowance amounts and selection terms stated in the accepted quote.";
export function isMsaReviewPrompt(value: string) {
  const normalize = (text: string) =>
    text.trim().replace(/\s+/g, " ").toLowerCase();
  return [msaExclusionsReviewPrompt, msaAllowancesReviewPrompt].some(
    (prompt) => normalize(prompt) === normalize(value),
  );
}

function removeExplicitNone(text: string, kind: "allowances" | "exclusions") {
  const pattern =
    kind === "allowances"
      ? /\b(?:no\s+(?:material\s+)?allowances?(?:\s+(?:are\s+)?(?:included|apply|provided))?|allowances?\s*:\s*(?:none|not applicable|n\/a))\b(?=\s*$)/gi
      : /\b(?:no\s+(?:(?:additional|project-specific)\s+)?exclusions?(?:\s+(?:are\s+)?(?:listed|apply))?|exclusions?\s*:\s*(?:none|not applicable|n\/a)|nothing\s+is\s+excluded|no\s+work\s+is\s+excluded)\b(?=\s*$)/gi;
  // Leave statements with exceptions under review rather than inferring their terms.
  return text
    .split(/([\n;.!?]+)/)
    .map((clause) =>
      /\b(?:except|excluding|but|unless|other than)\b/i.test(clause)
        ? clause
        : clause.replace(pattern, ""),
    )
    .join("");
}

function quotedAllowancesNeedReview(text: string) {
  text = removeExplicitNone(text, "allowances");
  if (!/\ballowances?\b/i.test(text)) return false;
  // Keep an item's title and description together so a planning title cannot
  // hide material allowances described elsewhere in that same scope item.
  if (
    /\b(materials?|tiles?|cabinets?|cabinetry|countertops?|flooring|fixtures?|appliances?|hardware|lumber|windows?|doors?|lighting|lights?|sinks?|faucets?|vanit(?:y|ies)|toilets?|showers?|tubs?|paint)\b/i.test(
      text,
    )
  )
    return true;
  return text.split(/[\n;.!?]+/).some((clause) => {
    if (!/\ballowances?\b/i.test(clause)) return false;
    // Only exempt clearly described planning services. Keep material-related
    // or ambiguous allowances under review, including mixed service/material clauses.
    const remaining = clause.replace(
      /\b(?:planning|design|layout|consultation)\s+allowances?\b|\ballowances?\s+for\s+(?:(?:kitchen|bathroom)\s+)?(?:planning|design|layout|consultation)\b/gi,
      "",
    );
    return /\ballowances?\b/i.test(remaining);
  });
}

export function defaultMsaContractTerms(
  project: Project | Quote,
  scope: AcceptedScopeItem[],
  legal?: LegalMsaTemplate | null,
): MsaContractTerms {
  const quoteTextBlocks = [
    project.description,
    (project as Project & { quoteNotes?: string }).quoteNotes || "",
    ...scope.map((item) => `${item.title}\n${item.details}`),
  ];
  const quoteText = quoteTextBlocks.join("\n");
  return {
    exclusions: /\b(exclusions?|excluded|not included)\b/i.test(
      removeExplicitNone(quoteText, "exclusions"),
    )
      ? msaExclusionsReviewPrompt
      : legal?.defaultTerms.exclusions || defaultMsaExclusions,
    allowances: quoteTextBlocks.some(quotedAllowancesNeedReview)
      ? msaAllowancesReviewPrompt
      : legal?.defaultTerms.allowances || defaultMsaAllowances,
    retainage: legal?.defaultTerms.retainage || defaultMsaRetainage,
    buildersRisk: legal?.defaultTerms.buildersRisk || defaultMsaBuildersRisk,
    siteAccess: legal?.defaultTerms.siteAccess || defaultMsaSiteAccess,
    plans: legal?.defaultTerms.plans || defaultMsaPlans,
  };
}

export function defaultMsaPaymentSchedule(
  project: Pick<Project, "category" | "name">,
  legal?: LegalMsaTemplate | null,
): MsaPaymentStep[] {
  return legalMsaPaymentSchedule(
    legal || defaultLegalDocumentSettings(true).msa!,
    project,
  );
}

export function msaPaymentAmounts(price: number, steps: MsaPaymentStep[]) {
  if (!steps.length) return [];
  const totalCents = Math.round(price * 100);
  const raw = steps.map((step) => (totalCents * step.percent) / 100);
  const cents = raw.map(Math.floor);
  const priority = raw
    .map((value, index) => ({ index, remainder: value - cents[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const remaining = totalCents - cents.reduce((sum, value) => sum + value, 0);
  for (let index = 0; index < remaining; index++)
    cents[priority[index % priority.length].index]++;
  return cents.map((value) => value / 100);
}

export type MsaPrefill = {
  owner: string;
  phone: string;
  email: string;
  project: string;
  address: string;
  description: string;
  quoteNumber: string;
  contractPrice: number | null;
  priceSource:
    "accepted price" | "accepted scope" | "current scope" | "missing";
  startDate: string;
  completionDate: string;
  scope: AcceptedScopeItem[];
  scopeSource: "accepted quote" | "current scope";
  paymentSchedule: MsaPaymentStep[];
  scheduleSource: "saved" | "default";
  permitResponsibility: MsaPermitResponsibility;
  exclusions: string;
  allowances: string;
  retainage: string;
  buildersRisk: string;
  siteAccess: string;
  plans: string;
  depositCollection: string;
  cancellationAddress: string;
  effectiveDate: string;
  companySigner: string;
  review: string[];
};

/** Suggestions for staff review, never a completed or signable agreement. */
export function msaPrefill(
  project: Project | Quote,
  items: ScopeItem[],
  legal?: LegalMsaTemplate | null,
): MsaPrefill {
  const currentItems = items.filter(
    (item) => item.projectId === project.id && isActiveScopeItem(item),
  );
  const hasAcceptedScope = Boolean(project.acceptedQuoteScope?.length);
  const scope = hasAcceptedScope
    ? project.acceptedQuoteScope!
    : acceptedScopeSnapshot(currentItems, project.category);
  const currentScope = currentItems.reduce(
    (sum, item) => sum + item.estimate,
    0,
  );
  const snapshotTotal = hasAcceptedScope
    ? scope.reduce((sum, item) => sum + item.amount, 0)
    : 0;
  const acceptedPrice =
    typeof project.contractPrice === "number" &&
    Number.isFinite(project.contractPrice) &&
    project.contractPrice > 0
      ? project.contractPrice
      : null;
  const contractPrice =
    acceptedPrice ??
    (snapshotTotal > 0 ? snapshotTotal : null) ??
    (currentScope > 0 ? currentScope : null);
  const contractTerms =
    project.msaContractTerms || defaultMsaContractTerms(project, scope, legal);

  const review = [
    "Confirm the legal owner and every person who must sign; the quote contact may not be the property owner.",
    project.msaPaymentSchedule
      ? "Review the saved payment milestones against the contract price before sending."
      : "Review and save the default payment milestones before sending. The amounts must total the contract price.",
    "Confirm the included work and any project-specific exclusions, allowances, or selection deadlines against the accepted quote.",
    "Confirm whether the default permit responsibility applies to this job, and identify any required permits.",
    "Confirm any separate plans or special site or access requirements for this project.",
    "Confirm whether the default builder’s risk insurance term applies to this project.",
    "Capture the authorized staff member who sends the MSA, including their title and signature.",
    "Set the effective date to the customer’s signing date and complete Exhibit G’s transaction date and cancellation deadline at that time.",
  ];
  if (!project.client.trim()) review.unshift("Add the customer name.");
  if (!project.address.trim()) review.unshift("Add the project address.");
  if (!contractPrice) review.unshift("Set and verify the contract price.");
  else if (!acceptedPrice)
    review.unshift(
      hasAcceptedScope
        ? "Verify the accepted scope total against the signed quote before using it as the contract price."
        : "Verify the current scope total against the accepted quote before using it as the contract price.",
    );
  if (!project.startDate || !project.endDate)
    review.unshift("Confirm the estimated project start and completion dates.");
  if (!scope.length) review.unshift("Add the detailed scope of work.");
  else if (!hasAcceptedScope)
    review.unshift(
      "Review the current quote items and price before sending anything for signature.",
    );

  return {
    owner: project.client.trim(),
    phone: project.clientPhone?.trim() || "",
    email: project.clientEmail?.trim() || "",
    project: project.name.trim(),
    address: project.address.trim(),
    description: project.description.trim(),
    quoteNumber: project.quoteNumber?.trim() || "",
    contractPrice,
    priceSource: acceptedPrice
      ? "accepted price"
      : contractPrice
        ? hasAcceptedScope
          ? "accepted scope"
          : "current scope"
        : "missing",
    startDate: project.startDate,
    completionDate: project.endDate,
    scope,
    scopeSource: hasAcceptedScope ? "accepted quote" : "current scope",
    paymentSchedule:
      project.msaPaymentSchedule || defaultMsaPaymentSchedule(project, legal),
    scheduleSource: project.msaPaymentSchedule ? "saved" : "default",
    permitResponsibility:
      project.msaPermitResponsibility ||
      legal?.permitResponsibility ||
      defaultMsaPermitResponsibility,
    ...contractTerms,
    depositCollection: defaultMsaDepositCollection,
    cancellationAddress: legal?.cancellationRecipient || msaCancellationAddress,
    effectiveDate: "Set when the customer signs",
    companySigner: "Assigned when the MSA is sent",
    review,
  };
}
