import type {
  Contact,
  Lead,
  LeadDisposition,
  LeadDispositionEvent,
  LeadStage,
  Quote,
  QuoteStatus,
} from "./types";

export function quotePrefillFromLead(
  lead: Lead,
  contact?: Contact | null,
): Partial<Quote> {
  const project = lead.project.trim() || "Project";
  const client = contact?.name.trim() || lead.name.trim();
  const street = contact?.address.trim() || "";
  const zip = contact?.zip.trim() || "";
  const address =
    zip && !street.includes(zip)
      ? [street, zip].filter(Boolean).join(", ")
      : street;
  const normalized = project.toLowerCase();
  const category = normalized.includes("bath")
    ? "Bathroom"
    : normalized.includes("kitchen")
      ? "Kitchen"
      : normalized.includes("basement") || normalized.includes("attic")
        ? "Basement"
        : normalized.includes("garage") || /\badu\b/.test(normalized)
          ? "Garage & ADU"
          : normalized.includes("deck") ||
              normalized.includes("exterior") ||
              normalized.includes("shed")
            ? "Outdoor"
            : normalized.includes("whole")
              ? "Whole home"
              : "Other";

  return {
    name: `${client} · ${project}`,
    client,
    clientEmail: contact?.email || "",
    clientPhone: contact?.phone || "",
    address,
    category,
    description: lead.projectDescription || "",
    contactId: contact?.id || lead.contactId,
    leadId: lead.id,
    status: "Draft",
    startDate: "",
    endDate: "",
    cover: "",
  };
}

/** Saved by website intake's spam screen and not yet restored by staff. */
export function isQuarantinedSpam(lead: Lead) {
  return (
    lead.disposition === "Spam" &&
    Boolean(lead.spamQuarantine) &&
    !lead.spamQuarantine?.restoredAt
  );
}

export function leadDisposition(lead: Lead): LeadDisposition {
  // Intake-quarantined leads keep their own Spam view so staff can review and
  // restore them; legacy Spam/Test values still read as Junk.
  if (isQuarantinedSpam(lead)) return "Spam";
  if (lead.disposition === "Spam" || lead.disposition === "Test") return "Junk";
  return lead.disposition || "Active";
}

export function isActiveFunnelLead(lead: Lead) {
  const disposition = leadDisposition(lead);
  return disposition === "Active";
}

/** Close-rate denominator excludes leads removed from the active funnel. */
export function countsTowardCloseRate(lead: Lead) {
  return isActiveFunnelLead(lead);
}

export function withDispositionChange(
  lead: Lead,
  next: LeadDisposition,
  actor: { id: string; name: string },
  at = new Date().toISOString(),
): Pick<Lead, "disposition" | "dispositionHistory"> {
  const from = leadDisposition(lead);
  if (from === next) {
    return {
      disposition: next,
      dispositionHistory: lead.dispositionHistory,
    };
  }
  const entry: LeadDispositionEvent = {
    at,
    byId: actor.id,
    byName: actor.name,
    from,
    to: next,
  };
  return {
    disposition: next,
    dispositionHistory: [...(lead.dispositionHistory || []), entry].slice(-100),
  };
}

export function stageForNewQuote(current: LeadStage): LeadStage {
  if (current === "New" || current === "Follow-up") return "Quote drafted";
  return current;
}

export function stageForQuoteStatus(
  status: QuoteStatus,
  current: LeadStage,
): LeadStage | null {
  if (status === "Draft") return stageForNewQuote(current);
  if (status === "Sent") return "Quote sent";
  if (status === "Accepted") return "Won";
  if (status === "Declined") return "Lost";
  if (status === "Expired") return "Stale";
  return null;
}

export function leadPatchFromQuote(
  lead: Lead,
  quote: Pick<Quote, "status" | "leadId">,
  options: { accepted?: boolean } = {},
): Partial<Lead> | null {
  if (options.accepted) return { status: "Won" };
  const next = stageForQuoteStatus(quote.status, lead.status);
  if (!next || next === lead.status) return null;
  return { status: next };
}

/**
 * "Not spam": restore an intake-quarantined lead to the start of the funnel.
 * Records the restore on the quarantine and in disposition history.
 */
export function notSpamRestorePatch(
  lead: Lead,
  actor: { id: string; name: string },
  at = new Date().toISOString(),
): Pick<
  Lead,
  "disposition" | "dispositionHistory" | "status" | "spamQuarantine"
> {
  if (!isQuarantinedSpam(lead) || !lead.spamQuarantine)
    throw new Error("Only quarantined spam leads can be restored.");
  const entry: LeadDispositionEvent = {
    at,
    byId: actor.id,
    byName: actor.name,
    from: "Spam",
    to: "Active",
  };
  return {
    disposition: "Active",
    status: "New",
    dispositionHistory: [...(lead.dispositionHistory || []), entry].slice(-100),
    spamQuarantine: {
      ...lead.spamQuarantine,
      restoredAt: at,
      restoredById: actor.id,
      restoredByName: actor.name,
    },
  };
}
