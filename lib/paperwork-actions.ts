import type { PaperworkConfiguration } from "./paperwork-schema";

// This registry owns DOM order, keyboard order, labels, and emphasis everywhere.
// Surfaces select capabilities; they never supply their own action order.
const actionRegistry = [
  { id: "edit", label: "Edit details", primary: false },
  { id: "preview", label: "Preview", primary: false },
  { id: "onsite", label: "Sign in person", primary: false },
  { id: "portal", label: "Send to portal", primary: true },
  { id: "complete", label: "Sign document", primary: true },
  { id: "download", label: "Download PDF", primary: false },
  { id: "close", label: "Close", primary: false },
  { id: "revise", label: "Prepare revised copy", primary: false },
  { id: "void", label: "Void paperwork", primary: false },
] as const;

export type PaperworkActionId = (typeof actionRegistry)[number]["id"];
export type PaperworkAction = {
  id: PaperworkActionId;
  label: string;
  primary: boolean;
};
type Completion = PaperworkConfiguration["completion"];

export function paperworkCompletionLabel(completion: Completion) {
  return completion === "signature"
    ? "Sign document"
    : completion === "form"
      ? "Complete form"
      : "Review document";
}

export function paperworkActions(
  ids: readonly PaperworkActionId[],
  completion: Completion = "signature",
): PaperworkAction[] {
  return actionRegistry
    .filter((action) => ids.includes(action.id))
    .map((action) => ({
      ...action,
      label:
        action.id === "complete"
          ? paperworkCompletionLabel(completion)
          : action.id === "onsite" && completion !== "signature"
            ? paperworkCompletionLabel(completion)
            : action.label,
    }));
}

export function staffPaperworkActions(document: {
  status: string;
  configuration: Pick<
    PaperworkConfiguration,
    "completion" | "inPerson" | "portal" | "audience"
  > &
    Partial<Pick<PaperworkConfiguration, "documentKind">>;
  canEdit?: boolean;
  history?: boolean;
}) {
  const ids: PaperworkActionId[] = ["preview"];
  if (document.history) ids.push("download");
  else {
    if (document.status === "draft" && document.canEdit !== false)
      ids.push("edit");
    if (!["completed", "void"].includes(document.status)) {
      if (document.configuration.inPerson) ids.push("onsite");
      if (
        document.configuration.portal &&
        document.configuration.audience === "customer"
      )
        ids.push("portal");
    }
  }
  return paperworkActions(ids, document.configuration.completion).map(
    (action) =>
      action.id === "edit" && document.configuration.documentKind === "custom"
        ? { ...action, label: "Edit draft" }
        : action,
  );
}

export function portalPaperworkActions(document: {
  status: string;
  canOpen: boolean;
  recipientComplete: boolean;
  configuration: { completion: Completion };
  history?: boolean;
}) {
  if (
    !document.canOpen ||
    document.status === "draft" ||
    document.status === "void"
  )
    return [];
  return paperworkActions(
    !document.history &&
      !document.recipientComplete &&
      document.status !== "completed"
      ? ["preview", "complete"]
      : ["preview"],
    document.configuration.completion,
  );
}

export function staffPaperworkManagementActions(
  status: string,
  canRevise: boolean,
) {
  const ids: PaperworkActionId[] = [];
  if (status !== "draft" && canRevise) ids.push("revise");
  if (!["completed", "void"].includes(status)) ids.push("void");
  return paperworkActions(ids);
}
