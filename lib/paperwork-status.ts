/** Display the next required action without changing stored workflow states. */
export function paperworkStatusLabel(document: {
  status: string;
  configuration: { completion: string };
  recipients: { partyType?: string; status?: string }[];
}) {
  if (document.status === "draft") return "Unsent";
  if (document.status === "completed") return "Completed";
  if (document.status === "void") return "Voided";
  if (["sent", "in_progress"].includes(document.status)) {
    if (document.configuration.completion !== "signature")
      return "Awaiting completion";
    const next = document.recipients.find(
      (recipient) => recipient.status !== "signed",
    );
    if (next?.partyType === "staff") return "Awaiting company signature";
    if (next?.partyType === "customer") return "Awaiting customer signature";
    return "Awaiting signature";
  }
  return document.status;
}
