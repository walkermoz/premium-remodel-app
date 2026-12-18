"use client";
import { useEffect, useState } from "react";
import { useBusinessConfig } from "./business-context";
import { defaultProjectTypes, projectTypeOptions } from "@/lib/project-types";
import { renderCommunicationTemplate } from "@/lib/communications-settings";
import {
  ArrowLeft,
  Check,
  Copy,
  CreditCard,
  Download,
  FileText,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  FileUp,
  RotateCcw,
  Tablet,
  Trash2,
} from "lucide-react";
import {
  quoteStatuses,
  type Attachment,
  type Entity,
  type EntityKind,
  type Quote,
  type ScopeItem,
  type User,
  type Workspace,
} from "@/lib/types";
import { projectFinances, scopeTotal } from "@/lib/project-finances";
import { msaPaymentRows } from "@/lib/msa-contract";
import { DEFAULT_QUOTE_PROJECT_NAME } from "@/lib/scope-projects";
import { orderedScopeItems } from "@/lib/scope-order";
import { Empty } from "./ui";
import type { Editor } from "./entity-form";
import ScopeTable from "./scope-table";
import { isActiveScopeItem } from "@/lib/scope-archive";
import FilesPanel from "./files-panel";
import QuotePhotosPanel from "./quote-photos-panel";
import QuoteImportDialog from "./quote-import-dialog";
import MsaDraftPanel from "./msa-draft-panel";
import type { ImportedQuote } from "@/lib/quote-import";
import QuoteProjectHandoffDemo from "./quote-project-handoff-demo";
import QuoteWorkflowStepper, {
  type QuoteWorkflowStep,
} from "./quote-workflow-stepper";
import MsaSigningPanel from "./msa-signing-panel";
import DocumentPreparationDialog from "./document-preparation-dialog";
import QuotePaperworkPanel from "./quote-paperwork-panel";
import QuoteSigningPanel from "./quote-signing-panel";
import RoomScansPanel from "./room-scans-panel";
import QuoteCustomerPreview from "./quote-customer-preview";
import displayStyles from "./quote-display-control.module.css";
import {
  quotePriceDisplayOptions,
  resolveQuotePriceDisplay,
} from "@/lib/quote-price-display";
import { useRegionalFormat } from "./regional-format-context";
import AgreementPacketPanel from "./agreement-packet-panel";
import DocumentSigningPanel from "./document-signing-panel";
import SigningPacketSummary from "./signing-packet-summary";
import QuoteNextAction from "./quote-next-action";
import QuoteFlowRenderer from "./quote-flow-renderer";
import QuoteFlowInPersonControl from "./quote-flow-in-person-control";
import QuoteFlowFileControl from "./quote-flow-file-control";
import QuoteFlowPaymentControl from "./quote-flow-payment-control";
import {
  quoteFlowConditionsMatch,
  type QuoteFlowCondition,
  type QuoteFlowDefinition,
  type QuoteFlowStage,
} from "@/lib/quote-flow-schema";
import { premiumQuoteSigningPacket } from "@/lib/document-signing";
import { quoteFlowDefinitionProgress } from "@/lib/quote-flow-progress";
import { buildQuoteWorkflowState } from "@/lib/quote-workflow-state";
import { connectionIsReady } from "@/lib/organization-connections.types";
import { useOrganizationConnection } from "./use-organization-connections";
import ConnectionRequirement from "./connection-requirement";

type QuoteFlowInstanceDto = {
  id: string;
  status: "active" | "completed" | "cancelled";
  currentStageId: string;
  definition: QuoteFlowDefinition;
  values: Array<{
    stageId: string;
    blockId: string;
    value: unknown;
  }>;
  events: Array<{
    id: string;
    stageId: string;
    blockId: string;
    eventType: string;
    actorName: string | null;
    createdAt: string;
  }>;
};

function legacyStepForStage(stage: QuoteFlowStage): QuoteWorkflowStep | null {
  if (
    stage.type === "quote_builder" &&
    stage.blocks.some(
      (block) => block.config.renderer === "premium_quote_builder_v1",
    )
  )
    return "quote";
  if (
    stage.type === "agreement_details" &&
    stage.blocks.some(
      (block) => block.config.renderer === "legacy_premium_msa_v1",
    )
  )
    return "agreement";
  if (
    stage.type === "signature_collection" &&
    stage.blocks.some(
      (block) =>
        block.bindingKey === "agreement.staff_signature" ||
        block.config.renderer === "legacy_premium_msa_staff_v1",
    )
  )
    return "company";
  if (
    stage.type === "delivery" &&
    stage.blocks.some(
      (block) => block.config.renderer === "legacy_quote_portal_v1",
    )
  )
    return "customer";
  if (
    stage.type === "deposit_payment" &&
    stage.blocks.some((block) => block.type === "deposit_collection")
  )
    return "deposit";
  if (
    stage.type === "project_conversion" &&
    stage.blocks.some(
      (block) => block.config.renderer === "premium_quote_promotion_v1",
    )
  )
    return "project";
  return null;
}

function agreementTemplateForStage(
  definition: QuoteFlowDefinition,
  stageId: string,
) {
  const stageIndex = definition.stages.findIndex(
    (stage) => stage.id === stageId,
  );
  for (let index = stageIndex; index >= 0; index -= 1) {
    const document = [...definition.stages[index].blocks]
      .reverse()
      .find(
        (block) =>
          block.enabled &&
          ["uploaded_pdf", "generated_document"].includes(block.type) &&
          typeof block.config.templateId === "string",
      );
    if (document) return String(document.config.templateId);
  }
  return null;
}

export default function QuotesPanel({
  workspace,
  search,
  onNew,
  onOpen,
  onImport,
  onSaveQuote,
  onRefresh,
  canEdit,
  demo,
}: {
  workspace: Workspace;
  search: string;
  onNew: () => void;
  onOpen: (id: string) => void;
  onImport: (
    quotes: ImportedQuote[],
    options: { combine: boolean; combinedName: string },
  ) => Promise<void>;
  onSaveQuote: (
    data: Record<string, unknown>,
    quote: Quote,
  ) => Promise<unknown>;
  demo: boolean;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
}) {
  const types = useBusinessConfig()?.projectTypes || defaultProjectTypes;
  const [projectTypeFilter, setProjectTypeFilter] = useState("");
  const regional = useRegionalFormat();
  const [filter, setFilter] = useState("Active");
  const [importOpen, setImportOpen] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [actionError, setActionError] = useState("");
  const quotes = workspace.quotes || [];
  const activeQuotes = quotes.filter((quote) => !quote.junkedAt);
  const currentQuotes = activeQuotes.filter((quote) =>
    ["Draft", "Sent", "Accepted"].includes(quote.status),
  );
  const visible = quotes
    .filter(
      (quote) =>
        (!projectTypeFilter || quote.category === projectTypeFilter) &&
        (filter === "Junk"
          ? Boolean(quote.junkedAt)
          : !quote.junkedAt &&
            (filter === "All quotes" ||
              (filter === "Active"
                ? ["Draft", "Sent", "Accepted"].includes(quote.status)
                : quote.status === filter))) &&
        `${quote.name} ${quote.client} ${quote.address} ${quote.clientEmail || ""} ${quote.clientPhone || ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sent = activeQuotes.filter((quote) => quote.status === "Sent");
  const sentCount = activeQuotes.filter((quote) =>
    Boolean(quote.quoteSentAt),
  ).length;
  const wonCount =
    workspace.projects.filter(
      (project) => Boolean(project.quoteAcceptedAt) && !project.sourceQuoteId,
    ).length +
    activeQuotes.filter((quote) => quote.status === "Accepted").length;
  const closeRate =
    sentCount > 0 ? Math.round((wonCount / sentCount) * 1000) / 10 : 0;
  async function changeStatus(quote: Quote, status: Quote["status"]) {
    setSavingId(quote.id);
    setActionError("");
    try {
      if (demo) await onSaveQuote({ ...quote, status }, quote);
      else {
        const response = await fetch(`/api/quotes/${quote.id}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, updatedAt: quote.updatedAt }),
        });
        const body = await response.json();
        if (!response.ok)
          throw Error(body.error || "Could not change quote status.");
        await onRefresh();
        if (body.warnings?.length) setActionError(body.warnings.join(" "));
      }
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not change quote status.",
      );
    } finally {
      setSavingId("");
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">BEFORE THE WORK BEGINS</span>
          <h1>
            Quotes<span className="heading-dot">.</span>
          </h1>
          <p>
            Track quotes through customer approval, agreement signing, and the
            deposit before work moves into Projects.
          </p>
        </div>
        <div className="project-actions">
          {!demo && (
            <button
              className="button secondary"
              onClick={() => setImportOpen(true)}
            >
              <FileUp size={16} /> Import PDFs
            </button>
          )}
          <button className="button primary" onClick={onNew}>
            <Plus size={17} /> New quote
          </button>
        </div>
      </div>
      <div className="quote-summary">
        <FileText size={20} />
        <div>
          <strong>
            {sent.length} {sent.length === 1 ? "quote" : "quotes"} awaiting a
            decision
          </strong>
          <span>
            {regional.money(
              sent.reduce(
                (sum, quote) => sum + scopeTotal(workspace.scope, quote.id),
                0,
              ),
            )}{" "}
            in sent quotes
          </span>
        </div>
      </div>
      <div className="quote-close-rate" aria-label="Close rate">
        <article>
          <strong>{sentCount}</strong>
          <span>Quotes sent</span>
        </article>
        <article>
          <strong>{wonCount}</strong>
          <span>Quotes won</span>
        </article>
        <article>
          <strong>{closeRate}%</strong>
          <span>Close rate (won ÷ sent)</span>
        </article>
      </div>
      <label className="sort-select">
        <select
          aria-label="Filter quotes by type"
          value={projectTypeFilter}
          onChange={(event) => setProjectTypeFilter(event.target.value)}
        >
          <option value="">All project types</option>
          {projectTypeOptions(
            types,
            quotes.map((quote) => quote.category),
          ).map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      <div className="filter-tabs quote-filters" aria-label="Filter quotes">
        {["Active", "All quotes", ...quoteStatuses, "Junk"].map((status) => (
          <button
            key={status}
            className={status === filter ? "active" : ""}
            aria-pressed={status === filter}
            onClick={() => setFilter(status)}
          >
            {status}
            <span>
              {status === "Active"
                ? currentQuotes.length
                : status === "All quotes"
                  ? activeQuotes.length
                  : status === "Junk"
                    ? quotes.filter((quote) => Boolean(quote.junkedAt)).length
                    : activeQuotes.filter((quote) => quote.status === status)
                        .length}
            </span>
          </button>
        ))}
      </div>
      {visible.length ? (
        <div className="quote-list">
          {visible.map((quote) => {
            const isJunk = Boolean(quote.junkedAt);
            return (
              <div className="quote-row" key={quote.id}>
                <button
                  type="button"
                  className="quote-row-open"
                  onClick={() => onOpen(quote.id)}
                >
                  <div className="quote-row-info">
                    <strong>{quote.name}</strong>
                    <span>{quote.client || "No client added"}</span>
                    <small>
                      <MapPin size={12} />
                      {quote.address || "No address added"}
                    </small>
                  </div>
                  <div className="quote-row-price">
                    <strong>
                      {regional.money(scopeTotal(workspace.scope, quote.id))}
                    </strong>
                    <span>Scope total</span>
                  </div>
                </button>
                <div className="quote-row-status">
                  <select
                    aria-label={`Status for ${quote.name}`}
                    value={quote.status}
                    disabled={
                      !canEdit ||
                      Boolean(savingId) ||
                      Boolean(quote.quoteAcceptance)
                    }
                    title={
                      quote.quoteAcceptance
                        ? "Customer-signed quotes keep their accepted status."
                        : undefined
                    }
                    onChange={(event) =>
                      void changeStatus(
                        quote,
                        event.target.value as Quote["status"],
                      )
                    }
                  >
                    {quoteStatuses.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                  <small>
                    {quote.status === "Sent" && quote.quoteSentAt
                      ? `Sent ${regional.date(quote.quoteSentAt)}`
                      : `Updated ${regional.date(quote.updatedAt)}`}
                  </small>
                </div>
                <button
                  type="button"
                  className={`row-junk-action ${isJunk ? "restore" : ""}`}
                  aria-label={
                    isJunk
                      ? `Restore ${quote.name} to quotes`
                      : `Move ${quote.name} to junk`
                  }
                  title={isJunk ? "Restore to Quotes" : "Move to Junk"}
                  disabled={savingId === quote.id}
                  onClick={async () => {
                    setSavingId(quote.id);
                    setActionError("");
                    try {
                      await onSaveQuote(
                        {
                          ...quote,
                          junkedAt: isJunk ? null : new Date().toISOString(),
                        },
                        quote,
                      );
                    } catch (error) {
                      setActionError(
                        error instanceof Error
                          ? error.message
                          : "Could not update this quote.",
                      );
                    } finally {
                      setSavingId("");
                    }
                  }}
                >
                  {isJunk ? (
                    <RotateCcw size={16} aria-hidden="true" />
                  ) : (
                    <Trash2 size={16} aria-hidden="true" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <Empty
          title={
            quotes.length
              ? "No matching quotes"
              : "Your next project starts with a quote"
          }
          text={
            quotes.length
              ? "Try another status or search."
              : "Add a lead, build the scope and price, then mark the quote as sent."
          }
          action={
            <button className="button secondary" onClick={onNew}>
              <Plus size={15} />
              New quote
            </button>
          }
        />
      )}
      {actionError && (
        <div className="alert quote-list-alert" role="alert">
          {actionError}
        </div>
      )}
      {importOpen && (
        <QuoteImportDialog
          onClose={() => setImportOpen(false)}
          onImport={onImport}
        />
      )}
    </>
  );
}

export function QuoteDetail({
  quote,
  workspace,
  user,
  config,
  demo,
  onBack,
  onEdit,
  onSave,
  onReorderScope,
  onPriceScope,
  onAccept,
  onDelete,
  onUpload,
  onSent,
  onProjectReady,
}: {
  quote: Quote;
  workspace: Workspace;
  user: User;
  config: import("@/lib/business-config").BusinessConfig;
  demo: boolean;
  onBack: () => void;
  onEdit: (editor: Editor) => void;
  onSave: (
    kind: EntityKind,
    data: Record<string, unknown>,
    entity?: Entity,
  ) => Promise<Entity>;
  onReorderScope: (
    quoteId: string,
    items: ScopeItem[],
    movingId: string,
  ) => Promise<ScopeItem[]>;
  onPriceScope: (
    quoteId: string,
    items: ScopeItem[],
    subMultiplier: number,
    materialMultiplier: number,
  ) => Promise<ScopeItem[]>;
  onAccept: (quote: Quote) => Promise<void>;
  onDelete: (kind: EntityKind, entity: Entity) => void;
  onUpload: (file: File, projectId: string) => Promise<Attachment>;
  onSent: () => Promise<void>;
  onProjectReady: (id: string) => void;
}) {
  const regional = useRegionalFormat();
  const { capability: mailCapability, loading: mailConnectionLoading } =
    useOrganizationConnection("google_mail", demo);
  const mailReady = connectionIsReady(mailCapability);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sendOpen, setSendOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sendRequestId, setSendRequestId] = useState("");
  const [onsiteBusy, setOnsiteBusy] = useState(false);
  const [portalUrl, setPortalUrl] = useState("");
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalMessage, setPortalMessage] = useState("");
  const clientFirstName = quote.client.trim().split(/\s+/)[0] || "there";
  const senderFirstName = user.name.trim().split(/\s+/)[0] || "The team";
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [checkRequestId, setCheckRequestId] = useState(() =>
    crypto.randomUUID(),
  );
  const items = orderedScopeItems(
    workspace.scope.filter((item) => item.projectId === quote.id),
  );
  const activeItems = items.filter(isActiveScopeItem);
  const files = workspace.attachments.filter(
    (file) => file.projectId === quote.id,
  );
  const finances = projectFinances(quote, items);
  const overviewPhotos = (quote.quotePhotos || [])
    .flatMap((photo) => {
      const file = files.find(
        (candidate) => candidate.id === photo.attachmentId,
      );
      return file ? [{ photo, file }] : [];
    })
    .slice(0, 2);
  const signedScope =
    quote.status === "Accepted" && Boolean(quote.quoteAcceptance);
  const scopeLocked = quote.status === "Accepted";
  const signedMsa = quote.msaAgreement?.status === "signed";
  const signingPacket = premiumQuoteSigningPacket(quote, {
    organizationName: config.profile.name,
    currentUser: user,
  });
  const quoteSigningDocument = signingPacket.documents[0];
  const agreementSigningDocument = signingPacket.documents[1];
  const depositCents = signedMsa
    ? Math.round(msaPaymentRows(quote.msaAgreement!)[0]?.amount * 100)
    : 0;
  const paidCents = (workspace.activities || [])
    .filter(
      (item) =>
        item.projectId === quote.id && item.activityType === "Payment received",
    )
    .reduce((sum, item) => sum + Math.round((item.amount || 0) * 100), 0);
  const dueCents = Math.max(0, depositCents - paidCents);
  const readyForProjects =
    signedScope && signedMsa && depositCents > 0 && dueCents === 0;
  const handoffDemo = false;
  const canMarkInPerson =
    user.group === "owner" ||
    config.rolePermissions[user.group].includes("agreements.mark_in_person");
  const canSignOnBehalf =
    user.group === "owner" ||
    config.rolePermissions[user.group].includes("agreements.sign_on_behalf");
  const canViewStaffFlowContent =
    user.group === "owner" ||
    config.rolePermissions[user.group].includes(
      "quote_flows.staff_content.view",
    );
  const canOverrideFlow =
    user.group === "owner" ||
    config.rolePermissions[user.group].includes("quote_flows.override");
  const [workflowStep, setWorkflowStepState] = useState<QuoteWorkflowStep>(
    () =>
      readyForProjects ? "project" : quote.quoteSentAt ? "customer" : "quote",
  );
  const unifiedDocuments = true;
  const [creatingProject, setCreatingProject] = useState(false);
  const [workspaceSection, setWorkspaceSection] = useState<
    "quote" | "documents"
  >(() => (quote.quoteSentAt || quote.msaAgreement ? "documents" : "quote"));
  const [preparingAgreement, setPreparingAgreement] = useState(false);
  useEffect(() => {
    if (
      new URLSearchParams(window.location.search).get("tab") === "paperwork"
    ) {
      const timer = window.setTimeout(
        () => setWorkspaceSection("documents"),
        0,
      );
      return () => window.clearTimeout(timer);
    }
  }, [quote.id]);
  const [flowInstance, setFlowInstance] = useState<QuoteFlowInstanceDto | null>(
    null,
  );
  const [configuredStageId, setConfiguredStageId] = useState("");
  const [flowValueBusy, setFlowValueBusy] = useState("");
  const [flowPaymentRequestIds, setFlowPaymentRequestIds] = useState<
    Record<string, string>
  >({});
  const [pendingOverride, setPendingOverride] = useState<{
    stage: QuoteFlowStage;
    message: string;
  } | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const quoteDetailsReady = Boolean(
    quote.client.trim() && quote.clientEmail?.trim() && activeItems.length,
  );
  const agreementDetailsReady = Boolean(
    quote.msaPaymentSchedule?.length &&
    quote.msaPermitResponsibility &&
    quote.msaContractTerms,
  );
  const companyApprovalReady =
    !config.features.agreements ||
    (agreementDetailsReady && Boolean(quote.msaAgreement));
  const flowValues = Object.fromEntries(
    (flowInstance?.values || []).map((item) => [item.blockId, item.value]),
  );
  function resolveFlowCondition(condition: QuoteFlowCondition) {
    const key = condition.fieldKey || "";
    const quoteData = quote as unknown as Record<string, unknown>;
    if (condition.field === "quote.total") return finances.total;
    if (condition.field === "quote.item_ids")
      return activeItems.map((item) => item.id);
    if (condition.field === "quote.categories")
      return activeItems.map((item) => item.sectionName || quote.category);
    if (condition.field === "project.type") return quote.category;
    if (condition.field === "staff.role") return user.group;
    if (condition.field === "payment.status")
      return readyForProjects ? "paid" : paidCents > 0 ? "partial" : "unpaid";
    if (condition.field === "signature.status")
      return signedScope && signedMsa
        ? "complete"
        : signedScope
          ? "quote_signed"
          : "pending";
    if (condition.field === "contact.field") {
      const contact: Record<string, unknown> = {
        name: quote.client,
        email: quote.clientEmail,
        phone: quote.clientPhone,
        address: quote.address,
      };
      return contact[key];
    }
    if (condition.field === "project.field") return quoteData[key];
    if (
      condition.field === "custom.field" ||
      condition.field === "customer.response"
    )
      return flowValues[key];
    return undefined;
  }
  const configuredStages = (flowInstance?.definition.stages || []).filter(
    (stage) =>
      stage.enabled &&
      quoteFlowConditionsMatch(stage.conditions, resolveFlowCondition),
  );
  const combinedDocumentsStage =
    configuredStages.some(
      (stage) =>
        stage.type === "agreement_details" &&
        stage.blocks.some(
          (block) => block.bindingKey === "agreement.staff_signature",
        ),
    ) ||
    (!configuredStages.length && config.features.agreements);
  const configuredStepNumber = (
    step: QuoteWorkflowStep,
    legacyNumber: number,
  ) => {
    const index = configuredStages.findIndex(
      (stage) => legacyStepForStage(stage) === step,
    );
    if (index >= 0) return index + 1;
    return combinedDocumentsStage && legacyNumber > 2
      ? legacyNumber - 1
      : legacyNumber;
  };
  const configuredBlocks = configuredStages.flatMap((stage) => stage.blocks);
  const requiresAgreement =
    config.features.agreements &&
    (configuredBlocks.length === 0 ||
      configuredBlocks.some((block) =>
        [
          "agreement.premium_msa",
          "agreement.staff_signature",
          "agreement.customer_signature",
        ].includes(block.bindingKey || ""),
      ));
  const requiresPayment =
    configuredBlocks.length === 0 ||
    configuredBlocks.some((block) => block.type === "deposit_collection");
  const contactReady = Boolean(
    quote.client.trim() &&
    (quote.clientEmail?.trim() || quote.clientPhone?.trim()),
  );
  const bindingCompletion: Record<string, boolean> = {
    "quote.contact": contactReady,
    "quote.items": activeItems.length > 0,
    "quote.scope": activeItems.length > 0,
    "quote.notes": true,
    "quote.attachments": true,
    "agreement.premium_msa": Boolean(quote.msaAgreement),
    "agreement.payment_schedule": Boolean(quote.msaPaymentSchedule?.length),
    "agreement.terms": Boolean(quote.msaContractTerms),
    "agreement.staff_signature": Boolean(quote.msaAgreement),
    delivery: Boolean(quote.quoteSentAt || quote.quoteOnsiteAt),
    "quote.customer_signature": signedScope,
    "agreement.customer_signature": signedMsa,
    "payment.deposit": !requiresPayment || (depositCents > 0 && dueCents === 0),
    "project.conversion": false,
  };
  const configuredProgress = flowInstance
    ? quoteFlowDefinitionProgress(flowInstance.definition, {
        values: flowValues,
        bindings: bindingCompletion,
        resolveCondition: resolveFlowCondition,
      })
    : [];
  const completionByStageId = Object.fromEntries(
    configuredProgress.map((stage) => [stage.stageId, stage.complete]),
  );
  const workflowState = buildQuoteWorkflowState({
    contactReady,
    deliveryReady: Boolean(quote.clientEmail?.trim()),
    quoteReady: contactReady && activeItems.length > 0,
    packet: signingPacket,
    requiresAgreement,
    agreementDetailsReady: !requiresAgreement || agreementDetailsReady,
    agreementPrepared: !requiresAgreement || Boolean(quote.msaAgreement),
    requiresPayment,
    paymentRequiredCents: depositCents,
    paymentPaidCents: paidCents,
  });
  const workflowNextAction = combinedDocumentsStage
    ? workflowState.nextAction.id === "complete_agreement_details"
      ? {
          ...workflowState.nextAction,
          title: "Complete the documents",
          detail:
            "Confirm the agreement details, then add the company signature in the same step.",
        }
      : workflowState.nextAction.id === "company_approval"
        ? {
            ...workflowState.nextAction,
            title: "Sign the documents",
            detail:
              "Review the agreement and add the company representative’s signature before customer delivery.",
          }
        : workflowState.nextAction
    : workflowState.nextAction;
  const activeConfiguredStage = configuredStages.find(
    (stage) => stage.id === configuredStageId,
  );
  const activeAgreementTemplateId =
    flowInstance && activeConfiguredStage
      ? agreementTemplateForStage(
          flowInstance.definition,
          activeConfiguredStage.id,
        )
      : null;
  const activeLegacyStep = activeConfiguredStage
    ? legacyStepForStage(activeConfiguredStage)
    : workflowStep;
  const showingCustomStage =
    !unifiedDocuments &&
    Boolean(
      activeConfiguredStage &&
      !legacyStepForStage(activeConfiguredStage) &&
      (!unifiedDocuments ||
        workspaceSection ===
          (activeConfiguredStage.type === "quote_builder"
            ? "quote"
            : "documents")),
    );
  const showDocuments = unifiedDocuments && workspaceSection === "documents";
  const showQuoteStage =
    !showingCustomStage &&
    (unifiedDocuments
      ? workspaceSection === "quote"
      : activeLegacyStep === "quote");
  const showAgreementStage =
    !unifiedDocuments &&
    !showingCustomStage &&
    activeLegacyStep === "agreement";
  const showCompanyStage =
    !unifiedDocuments && !showingCustomStage && activeLegacyStep === "company";
  const showCustomerStage =
    showDocuments ||
    (!showingCustomStage &&
      !unifiedDocuments &&
      activeLegacyStep === "customer");
  const showDepositStage =
    (!unifiedDocuments && showDocuments && signedScope && signedMsa) ||
    (!showingCustomStage &&
      !unifiedDocuments &&
      activeLegacyStep === "deposit");
  const showProjectStage =
    (!unifiedDocuments && showDocuments && readyForProjects) ||
    (!showingCustomStage &&
      !unifiedDocuments &&
      activeLegacyStep === "project");
  const activeStageHasBlock = (
    predicate: (block: QuoteFlowStage["blocks"][number]) => boolean,
  ) =>
    unifiedDocuments
      ? !configuredStages.length || configuredBlocks.some(predicate)
      : !activeConfiguredStage || activeConfiguredStage.blocks.some(predicate);
  const showQuoteDocument = activeStageHasBlock(
    (block) => block.bindingKey === "quote.customer_signature",
  );
  const showAgreementDocument =
    config.features.agreements &&
    activeStageHasBlock(
      (block) => block.bindingKey === "agreement.customer_signature",
    );
  const showDepositObject = activeStageHasBlock(
    (block) => block.type === "deposit_collection",
  );

  useEffect(() => {
    if (unifiedDocuments || demo || handoffDemo) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        let response = await fetch(
          `/api/quote-flow-instances?quoteId=${encodeURIComponent(quote.id)}`,
          { cache: "no-store" },
        );
        let body = await response.json().catch(() => ({}));
        let instance = body.instance as QuoteFlowInstanceDto | null;
        if (response.ok && !instance) {
          response = await fetch("/api/quote-flow-instances", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quoteId: quote.id }),
          });
          body = await response.json().catch(() => ({}));
          instance = response.ok ? (body as QuoteFlowInstanceDto) : null;
        }
        if (!cancelled && instance) {
          setFlowInstance(instance);
          setConfiguredStageId(instance.currentStageId);
          const stage = instance.definition.stages.find(
            (candidate) => candidate.id === instance.currentStageId,
          );
          const mapped = stage ? legacyStepForStage(stage) : null;
          if (mapped) setWorkflowStepState(mapped);
        }
      } catch {
        // The legacy flow remains available if an organization has not
        // published a modular template yet.
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [demo, handoffDemo, quote.id, unifiedDocuments]);

  async function selectConfiguredStage(
    stage: QuoteFlowStage,
    allowOverride = false,
  ) {
    if (!flowInstance) {
      setConfiguredStageId(stage.id);
      if (unifiedDocuments)
        setWorkspaceSection(
          stage.type === "quote_builder" ? "quote" : "documents",
        );
      const mapped = legacyStepForStage(stage);
      if (mapped) setWorkflowStepState(mapped);
      return;
    }
    try {
      const response = await fetch(
        `/api/quote-flow-instances/${flowInstance.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "move_stage",
            stageId: stage.id,
            allowOverride,
            overrideReason: allowOverride ? overrideReason : "",
          }),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        if (response.status === 409 && canOverrideFlow)
          setPendingOverride({
            stage,
            message: body.error || "Required steps are incomplete.",
          });
        else
          setError(
            body.error || "Complete the required step before continuing.",
          );
        return;
      }
      setFlowInstance(body as QuoteFlowInstanceDto);
      setConfiguredStageId(stage.id);
      if (unifiedDocuments)
        setWorkspaceSection(
          stage.type === "quote_builder" ? "quote" : "documents",
        );
      const mapped = legacyStepForStage(stage);
      if (mapped) setWorkflowStepState(mapped);
      setPendingOverride(null);
      setOverrideReason("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not move to this step.",
      );
    }
  }

  function setWorkflowStep(step: QuoteWorkflowStep) {
    if (unifiedDocuments) {
      // Browsing the two workspace sections does not advance the persisted
      // flow cursor or override required custom steps.
      setWorkspaceSection(step === "quote" ? "quote" : "documents");
      return;
    }
    setWorkflowStepState(step);
    const configured = configuredStages.find(
      (stage) => legacyStepForStage(stage) === step,
    );
    if (configured) {
      const currentIndex = configuredStages.findIndex(
        (stage) => stage.id === configuredStageId,
      );
      const targetIndex = configuredStages.findIndex(
        (stage) => stage.id === configured.id,
      );
      const next =
        currentIndex >= 0 && targetIndex > currentIndex
          ? configuredStages[currentIndex + 1]
          : configured;
      if (next) void selectConfiguredStage(next);
    }
  }

  function selectWorkflowStage(id: string) {
    const configured = configuredStages.find((stage) => stage.id === id);
    if (configured) void selectConfiguredStage(configured);
    else setWorkflowStepState(id as QuoteWorkflowStep);
  }

  function goToNextActionStage() {
    const targetType = workflowState.nextAction.targetStageType;
    if (unifiedDocuments) {
      setWorkspaceSection(
        targetType === "quote_builder" ? "quote" : "documents",
      );
      if (
        targetType === "deposit_payment" ||
        targetType === "project_conversion"
      )
        window.setTimeout(
          () =>
            document
              .getElementById(
                targetType === "deposit_payment"
                  ? "quote-deposit-step"
                  : "quote-project-step",
              )
              ?.scrollIntoView({ behavior: "smooth", block: "center" }),
          0,
        );
      return;
    }
    const configured = configuredStages.find(
      (stage) =>
        stage.type === targetType ||
        (targetType === "signature_collection" &&
          stage.blocks.some(
            (block) => block.bindingKey === "agreement.staff_signature",
          )) ||
        (targetType === "deposit_payment" &&
          stage.blocks.some((block) => block.type === "deposit_collection")),
    );
    if (configured) {
      void selectConfiguredStage(configured);
      return;
    }
    const fallback: Record<typeof targetType, QuoteWorkflowStep> = {
      quote_builder: "quote",
      agreement_details: "agreement",
      signature_collection: "company",
      delivery: "customer",
      deposit_payment: "deposit",
      project_conversion: "project",
    };
    setWorkflowStep(fallback[targetType]);
    if (workflowState.nextAction.id === "collect_payment")
      window.setTimeout(
        () =>
          document
            .getElementById("quote-deposit-step")
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        0,
      );
  }

  async function saveFlowValue(blockId: string, value: unknown) {
    if (!flowInstance || !activeConfiguredStage) return;
    setFlowValueBusy(blockId);
    try {
      const response = await fetch(
        `/api/quote-flow-instances/${flowInstance.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_value",
            stageId: activeConfiguredStage.id,
            blockId,
            value,
          }),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not save this response.");
      setFlowInstance(body as QuoteFlowInstanceDto);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save this response.",
      );
    } finally {
      setFlowValueBusy("");
    }
  }

  async function uploadFlowFile(blockId: string, file: File) {
    setFlowValueBusy(blockId);
    try {
      const form = new FormData();
      form.set("projectId", quote.id);
      form.set("file", file);
      const response = await fetch("/api/files", {
        method: "POST",
        body: form,
      });
      const attachment = await response.json();
      if (!response.ok)
        throw new Error(attachment.error || "Could not upload this file.");
      await saveFlowValue(blockId, {
        id: attachment.id,
        name: attachment.name,
        mime: attachment.mime,
        size: attachment.size,
      });
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not upload this file.";
      setError(message);
      throw new Error(message);
    } finally {
      setFlowValueBusy("");
    }
  }

  async function markFlowSignedInPerson(
    blockId: string,
    input: { signedName: string; reference: string },
  ) {
    if (!flowInstance || !activeConfiguredStage) return;
    setFlowValueBusy(blockId);
    setError("");
    try {
      const response = await fetch(
        `/api/quote-flow-instances/${flowInstance.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "mark_signed_in_person",
            stageId: activeConfiguredStage.id,
            blockId,
            ...input,
          }),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not record this signature.");
      setFlowInstance(body as QuoteFlowInstanceDto);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not record this signature.",
      );
      throw cause;
    } finally {
      setFlowValueBusy("");
    }
  }

  async function signFlowOnBehalf(
    blockId: string,
    input: { signedName: string; authorization: string },
  ) {
    if (!flowInstance || !activeConfiguredStage) return;
    setFlowValueBusy(blockId);
    setError("");
    try {
      const response = await fetch(
        `/api/quote-flow-instances/${flowInstance.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "sign_on_behalf",
            stageId: activeConfiguredStage.id,
            blockId,
            ...input,
          }),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not record this signature.");
      setFlowInstance(body as QuoteFlowInstanceDto);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not record this signature.",
      );
      throw cause;
    } finally {
      setFlowValueBusy("");
    }
  }

  async function convertConfiguredFlowToProject(blockId: string) {
    if (!flowInstance || !activeConfiguredStage) return;
    setFlowValueBusy(blockId);
    setError("");
    try {
      const response = await fetch(
        `/api/quote-flow-instances/${flowInstance.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "convert_to_project",
            stageId: activeConfiguredStage.id,
            blockId,
          }),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not create this project.");
      onProjectReady(quote.id);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not create this project.",
      );
    } finally {
      setFlowValueBusy("");
    }
  }

  async function recordConfiguredFlowPayment(
    blockId: string,
    input: {
      amount: number;
      method: "Check" | "Cash" | "Bank transfer" | "Other";
      reference: string;
    },
  ) {
    if (!flowInstance || !activeConfiguredStage) return;
    const requestId = flowPaymentRequestIds[blockId] || crypto.randomUUID();
    setFlowPaymentRequestIds((current) => ({
      ...current,
      [blockId]: requestId,
    }));
    setFlowValueBusy(blockId);
    setError("");
    try {
      const response = await fetch(
        `/api/quote-flow-instances/${flowInstance.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "record_manual_payment",
            stageId: activeConfiguredStage.id,
            blockId,
            requestId,
            ...input,
          }),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not record this payment.");
      setFlowInstance(body as QuoteFlowInstanceDto);
      setFlowPaymentRequestIds((current) => {
        const next = { ...current };
        delete next[blockId];
        return next;
      });
      await onSent();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not record this payment.",
      );
    } finally {
      setFlowValueBusy("");
    }
  }
  async function recordCheck(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checkBusy) return;
    setCheckBusy(true);
    setCheckError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(
        `/api/quotes/${encodeURIComponent(quote.id)}/check-deposit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: checkRequestId,
            amount: String(form.get("amount") || ""),
            checkReference: String(form.get("checkReference") || ""),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not record the check.");
      if (result.projectReady) onProjectReady(quote.id);
      await onSent();
      setCheckRequestId(crypto.randomUUID());
    } catch (cause) {
      setCheckError(
        cause instanceof Error ? cause.message : "Could not record the check.",
      );
    } finally {
      setCheckBusy(false);
    }
  }
  async function change(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not update this quote.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function openEmail() {
    setError("");
    if (mailConnectionLoading || !mailReady) {
      setError(
        mailCapability?.detail ||
          "Connect the company mailbox in Settings before sending customer email.",
      );
      return;
    }
    try {
      const response = await fetch("/api/google-mail", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not check company email.");
      if (!data.connected)
        throw new Error(
          "Connect the company mailbox in Settings before sending a quote.",
        );
      setSendRequestId(crypto.randomUUID());
      setSendError("");
      setSendOpen(true);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not check company email.",
      );
    }
  }
  async function sendCustomerPortal() {
    if (mailConnectionLoading || !mailReady) {
      setError(
        mailCapability?.detail ||
          "Connect the company mailbox in Settings before sending the customer packet.",
      );
      return;
    }
    if (!signedScope) {
      await openEmail();
      return;
    }
    if (
      !quote.clientEmail ||
      !["prepared", "sent"].includes(quote.msaAgreement?.status || "") ||
      sendBusy
    )
      return;
    setSendBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/msa/${encodeURIComponent(quote.id)}/send`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ownerEmail: quote.clientEmail,
            retry: true,
          }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(result.error || "Could not send the customer packet.");
      await onSent();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not send the customer packet.",
      );
    } finally {
      setSendBusy(false);
    }
  }
  async function startOnsiteSigning() {
    if (onsiteBusy) return;
    setOnsiteBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/quotes/${encodeURIComponent(quote.id)}/onsite-signing`,
        { method: "POST" },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(result.error || "Could not start on-site signing.");
      window.location.assign(result.url);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start on-site signing.",
      );
      setOnsiteBusy(false);
    }
  }
  async function copyPortalLink() {
    if (portalBusy) return;
    setPortalBusy(true);
    setPortalMessage("");
    setError("");
    try {
      let url = portalUrl;
      if (!url) {
        const response = await fetch(
          `/api/client-links?kind=quote&projectId=${encodeURIComponent(quote.id)}`,
          { cache: "no-store" },
        );
        const result = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(result.error || "Could not load the portal link.");
        url = typeof result.url === "string" ? result.url : "";
        if (!url)
          throw new Error(
            "Send the customer packet or open on-device signing before copying the portal link.",
          );
        setPortalUrl(url);
      }
      await navigator.clipboard.writeText(url);
      setPortalMessage("Portal link copied.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not copy the portal link.",
      );
    } finally {
      setPortalBusy(false);
    }
  }
  async function sendEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sendBusy) return;
    if (
      (quote.quoteSentAt || quote.status === "Sent") &&
      !window.confirm(
        "This customer packet has already been sent. Send it again?",
      )
    )
      return;
    setSendBusy(true);
    setSendError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(
        `/api/quotes/${encodeURIComponent(quote.id)}/email`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: sendRequestId,
            recipientEmail: quote.clientEmail,
            subject: String(form.get("subject") || ""),
            message: String(form.get("message") || ""),
          }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not send the customer packet.");
      setSendOpen(false);
      try {
        await onSent();
      } catch {
        setError(
          "Gmail sent the quote, but the workspace could not refresh. Reload to see the updated status.",
        );
      }
      if (data.warning) setError(data.warning);
    } catch (caught) {
      setSendError(
        caught instanceof Error
          ? caught.message
          : "Could not send the customer packet.",
      );
    } finally {
      setSendBusy(false);
    }
  }
  const saveAgreementTerms = async (terms: {
    msaPaymentSchedule: import("@/lib/types").MsaPaymentStep[];
    msaPermitResponsibility: import("@/lib/types").MsaPermitResponsibility;
    msaContractTerms: import("@/lib/types").MsaContractTerms;
  }) => {
    const response = await fetch(
      `/api/msa/${encodeURIComponent(quote.id)}/terms`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: quote.updatedAt, ...terms }),
      },
    );
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not save agreement terms.");
    await onSent();
  };
  const agreementDetailsPanel =
    activeItems.length && config.features.agreements ? (
      <MsaDraftPanel
        key={`${quote.id}:${JSON.stringify(quote.msaPaymentSchedule)}:${quote.msaPermitResponsibility || ""}:${JSON.stringify(quote.msaContractTerms)}`}
        project={quote}
        items={items}
        signer={user}
        demo={demo}
        showSigning={false}
        canSendAgreement={false}
        prepareBeforeQuoteSignature
        onPrepared={onSent}
        onSaveTerms={saveAgreementTerms}
      />
    ) : activeItems.length && config.modules.agreements ? (
      <AgreementPacketPanel
        quote={quote}
        user={user}
        businessName={config.profile.name}
        demo={demo}
      />
    ) : null;
  const companyApprovalPanel =
    activeItems.length && config.features.agreements ? (
      <MsaDraftPanel
        key={`${quote.id}:company:${JSON.stringify(quote.msaPaymentSchedule)}:${quote.msaPermitResponsibility || ""}:${JSON.stringify(quote.msaContractTerms)}`}
        project={quote}
        items={items}
        signer={user}
        demo={demo}
        showSigning
        canSendAgreement={false}
        prepareBeforeQuoteSignature
        compact={unifiedDocuments}
        onEditCustomer={
          signedScope
            ? undefined
            : () => {
                setPreparingAgreement(false);
                onEdit({ kind: "quote", entity: quote });
              }
        }
        onPrepared={async () => {
          await onSent();
          setPreparingAgreement(false);
        }}
        onSaveTerms={saveAgreementTerms}
      />
    ) : null;
  const agreementPanel = agreementDetailsPanel;
  return (
    <div className="quote-detail">
      <button className="back-link" onClick={onBack}>
        <ArrowLeft size={15} />
        All quotes
      </button>
      <div className="project-heading">
        <div>
          <h1>{quote.name}</h1>
          <div className="project-address">
            <MapPin size={15} />
            {quote.address || "No address added"}
          </div>
          <div className="quote-header-contact">
            <strong>{quote.client || "No client added"}</strong>
            {quote.clientEmail && (
              <a href={`mailto:${quote.clientEmail}`}>
                <Mail size={14} />
                {quote.clientEmail}
              </a>
            )}
            {quote.clientPhone && (
              <a href={`tel:${quote.clientPhone.replace(/[^+\d]/g, "")}`}>
                <Phone size={14} />
                {quote.clientPhone}
              </a>
            )}
            {!quote.clientPhone && !quote.clientEmail && (
              <span>Add client contact details in Edit quote.</span>
            )}
          </div>
        </div>
        <div className="project-actions quote-header-actions">
          <div className="quote-header-status">
            <select
              aria-label="Quote status"
              value={quote.status}
              disabled={busy || signedScope}
              onChange={(event) =>
                void change(async () => {
                  if (demo) {
                    await onSave(
                      "quote",
                      { ...quote, status: event.target.value },
                      quote,
                    );
                    return;
                  }
                  const response = await fetch(
                    `/api/quotes/${quote.id}/status`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        status: event.target.value,
                        updatedAt: quote.updatedAt,
                      }),
                    },
                  );
                  const body = await response.json();
                  if (!response.ok)
                    throw Error(body.error || "Could not change quote status.");
                  await onSent();
                  if (body.warnings?.length) setError(body.warnings.join(" "));
                })
              }
            >
              {quoteStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
            {quote.quoteSentAt && (
              <small>Last shared {regional.date(quote.quoteSentAt)}</small>
            )}
          </div>
          {showQuoteStage && quote.status !== "Accepted" && (
            <button
              type="button"
              className="button secondary"
              disabled={
                busy || demo || !activeItems.length || !quote.clientEmail
              }
              title={
                !quote.clientEmail
                  ? "Add a customer email to send the quote"
                  : undefined
              }
              onClick={() => void openEmail()}
            >
              <Mail size={15} />
              Send quote
            </button>
          )}
          <button
            type="button"
            className="button primary"
            disabled={
              busy || (!quote.linkedProjectId && activeItems.length === 0)
            }
            onClick={() =>
              quote.linkedProjectId
                ? onProjectReady(quote.linkedProjectId)
                : setCreatingProject(true)
            }
          >
            {quote.linkedProjectId ? "Open project" : "Create project"}
          </button>
          {(!unifiedDocuments || !showDocuments) && (
            <a
              className="button secondary"
              href={`/api/quotes/${encodeURIComponent(quote.id)}/pdf`}
              download
            >
              <Download size={15} />
              {signedScope ? "Download signed quote" : "Download PDF"}
            </a>
          )}
          {quote.status !== "Accepted" && (handoffDemo || showQuoteStage) && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => onEdit({ kind: "quote", entity: quote })}
            >
              <Pencil size={15} /> Edit quote
            </button>
          )}
        </div>
      </div>
      {creatingProject && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Create project"
          >
            <header>
              <h2>Create project</h2>
            </header>
            <p>
              Create a Planning project from {quote.name}? The quote and its
              paperwork will stay linked.
            </p>
            <p>
              Quote status: {quote.status}. Outstanding paperwork and payments
              can be completed later.
            </p>
            <footer>
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setCreatingProject(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void change(async () => {
                    await onAccept(quote);
                    setCreatingProject(false);
                  })
                }
              >
                {busy ? "Creating…" : "Create project"}
              </button>
            </footer>
          </section>
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {sendOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !sendBusy)
              setSendOpen(false);
          }}
        >
          <form
            className="modal"
            onSubmit={(event) => void sendEmail(event)}
            aria-label="Send quote"
          >
            <header>
              <div>
                <h2>Send quote</h2>
                <p>Email the quote PDF and a private customer portal link.</p>
              </div>
            </header>
            <div className="form-fields">
              <label>
                To
                <input type="email" value={quote.clientEmail} readOnly />
              </label>
              <label>
                Subject
                <input
                  name="subject"
                  defaultValue={renderCommunicationTemplate(
                    config.communications.quoteSubjectTemplate,
                    {
                      "quote.name": quote.name,
                      "business.name": config.profile.name,
                      "customer.name": quote.client,
                      "customer.firstName": clientFirstName,
                      "sender.firstName": senderFirstName,
                    },
                  )}
                  required
                  maxLength={180}
                />
              </label>
              <label>
                Message
                <textarea
                  name="message"
                  defaultValue={renderCommunicationTemplate(
                    config.communications.quoteBodyTemplate,
                    {
                      "quote.name": quote.name,
                      "business.name": config.profile.name,
                      "customer.name": quote.client,
                      "customer.firstName": clientFirstName,
                      "sender.firstName": senderFirstName,
                    },
                  )}
                  required
                  rows={7}
                  maxLength={5000}
                />
              </label>
              {sendError && (
                <div className="alert" role="alert">
                  {sendError}
                </div>
              )}
            </div>
            <footer className="modal-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setPreviewOpen(true)}
              >
                Preview customer PDF
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={sendBusy}
                onClick={() => setSendOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={sendBusy || mailConnectionLoading || !mailReady}
              >
                {sendBusy ? "Sending…" : "Send quote"}
              </button>
            </footer>
          </form>
        </div>
      )}
      {previewOpen && !demo && (
        <QuoteCustomerPreview
          quoteId={quote.id}
          onClose={() => setPreviewOpen(false)}
        />
      )}
      {!handoffDemo && (
        <QuoteWorkflowStepper
          active={configuredStageId || workflowStep}
          quoteReady={quoteDetailsReady}
          agreementReady={!requiresAgreement || agreementDetailsReady}
          companyReady={companyApprovalReady}
          customerReady={signingPacket.status === "completed"}
          depositReady={
            !requiresPayment || (depositCents > 0 && dueCents === 0)
          }
          projectReady={readyForProjects}
          configuredStages={configuredStages}
          completionByStageId={completionByStageId}
          onSelect={selectWorkflowStage}
          workspace={
            unifiedDocuments
              ? {
                  section: workspaceSection,
                  onSelect: setWorkspaceSection,
                  paperworkEnabled: config.features.agreements,
                }
              : undefined
          }
        />
      )}
      {(!unifiedDocuments || !showDocuments) && (
        <div className="quote-overview">
          <div
            className={`quote-overview-metrics${config.quotePreferences.showInternalCosts ? "" : " quote-overview-metrics-solo"}`}
          >
            <div className="quote-overview-metric quote-price">
              <span>Scope total · quote price</span>
              <strong>{regional.money(finances.total)}</strong>
              <small>{activeItems.length} items</small>
            </div>
            {config.quotePreferences.showInternalCosts && (
              <div className="quote-overview-metric">
                <span>Total costs</span>
                <strong>{regional.money(finances.costs)}</strong>
              </div>
            )}
            {config.quotePreferences.showInternalCosts && (
              <div className="quote-overview-metric">
                <span>Profit</span>
                <strong
                  className={finances.margin < 0 ? "is-negative" : undefined}
                >
                  {regional.money(finances.margin)}
                </strong>
              </div>
            )}
          </div>
          {overviewPhotos.length > 0 && (
            <div
              className="quote-overview-photos"
              aria-label="Selected quote photos"
            >
              {overviewPhotos.map(({ photo, file }) => {
                const label =
                  photo.kind === "before"
                    ? "Before"
                    : photo.kind === "concept"
                      ? "AI concept"
                      : "Example";
                return (
                  <figure key={file.id}>
                    <img
                      src={
                        demo
                          ? file.path
                          : `/api/files?id=${encodeURIComponent(file.id)}`
                      }
                      alt={photo.caption || `${label} photo`}
                      title={photo.caption || file.name}
                    />
                    <figcaption>{label}</figcaption>
                  </figure>
                );
              })}
            </div>
          )}
        </div>
      )}
      {handoffDemo && quote.quoteSentAt && (
        <QuoteProjectHandoffDemo
          quote={quote}
          itemCount={activeItems.length}
          fileCount={files.length}
          agreementDetails={agreementPanel}
        />
      )}
      {!handoffDemo && !unifiedDocuments && !showDocuments && (
        <QuoteNextAction
          action={workflowNextAction}
          primary={
            ["complete_quote", "add_delivery_contact"].includes(
              workflowState.nextAction.id,
            ) ? (
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  if (
                    !contactReady ||
                    workflowState.nextAction.id === "add_delivery_contact"
                  ) {
                    onEdit({ kind: "quote", entity: quote });
                    return;
                  }
                  document
                    .getElementById("quote-items-section")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  if (unifiedDocuments && workspaceSection !== "quote") {
                    setWorkflowStep("quote");
                    window.setTimeout(
                      () =>
                        document
                          .getElementById("quote-items-section")
                          ?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          }),
                      0,
                    );
                  }
                }}
              >
                {workflowState.nextAction.id === "add_delivery_contact"
                  ? "Add customer email"
                  : contactReady
                    ? "Add the first item"
                    : "Edit customer details"}
              </button>
            ) : workflowState.nextAction.id === "share_packet" ? (
              <button
                type="button"
                className="button primary"
                disabled={
                  !quote.clientEmail ||
                  sendBusy ||
                  mailConnectionLoading ||
                  !mailReady
                }
                onClick={() => void sendCustomerPortal()}
              >
                <Mail size={15} aria-hidden="true" />
                {sendBusy ? "Sending…" : "Send customer packet"}
              </button>
            ) : workflowState.nextAction.id === "collect_signatures" ? (
              <button
                type="button"
                className="button primary"
                disabled={onsiteBusy}
                onClick={() =>
                  unifiedDocuments
                    ? setWorkspaceSection("documents")
                    : void startOnsiteSigning()
                }
              >
                <Tablet size={15} aria-hidden="true" />
                {onsiteBusy
                  ? "Opening…"
                  : unifiedDocuments
                    ? "Open document signatures"
                    : "Open signing on this device"}
              </button>
            ) : workflowState.nextAction.id === "complete" ? null : (
              <button
                type="button"
                className="button primary"
                onClick={goToNextActionStage}
              >
                {workflowState.nextAction.id === "create_project"
                  ? "Review and create project"
                  : workflowState.nextAction.id === "collect_payment"
                    ? "Review deposit"
                    : workflowState.nextAction.id === "company_approval"
                      ? combinedDocumentsStage
                        ? "Open Documents"
                        : "Review and sign agreement"
                      : combinedDocumentsStage
                        ? "Open Documents"
                        : "Open agreement details"}
              </button>
            )
          }
          secondary={
            workflowState.nextAction.id === "share_packet" ? (
              <button
                type="button"
                className="button secondary"
                disabled={onsiteBusy}
                onClick={() =>
                  unifiedDocuments
                    ? setWorkspaceSection("documents")
                    : void startOnsiteSigning()
                }
              >
                <Tablet size={15} aria-hidden="true" />
                {onsiteBusy ? "Opening…" : "Sign on this device"}
              </button>
            ) : workflowState.nextAction.id === "collect_signatures" &&
              quote.clientEmail ? (
              <button
                type="button"
                className="button secondary"
                disabled={sendBusy || mailConnectionLoading || !mailReady}
                onClick={() => void sendCustomerPortal()}
              >
                <Mail size={15} aria-hidden="true" />
                {sendBusy ? "Sending…" : "Resend customer packet"}
              </button>
            ) : null
          }
        />
      )}
      {!handoffDemo &&
        !showDocuments &&
        ["share_packet", "collect_signatures"].includes(
          workflowState.nextAction.id,
        ) && (
          <ConnectionRequirement
            capability={mailCapability}
            loading={mailConnectionLoading}
          />
        )}
      {pendingOverride && (
        <section
          className="workflow-override-panel"
          aria-label="Override required step"
        >
          <div>
            <strong>Required work is incomplete</strong>
            <p>{pendingOverride.message}</p>
          </div>
          <label>
            Override reason
            <input
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              placeholder="Explain why this quote can continue"
              minLength={5}
              maxLength={500}
            />
          </label>
          <div>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setPendingOverride(null);
                setOverrideReason("");
              }}
            >
              Keep working
            </button>
            <button
              type="button"
              className="button primary"
              disabled={overrideReason.trim().length < 5}
              onClick={() =>
                void selectConfiguredStage(pendingOverride.stage, true)
              }
            >
              Override and continue
            </button>
          </div>
        </section>
      )}
      {unifiedDocuments &&
        showDocuments &&
        configuredStages.some((stage) => !legacyStepForStage(stage)) && (
          <nav
            className="quote-document-requirements"
            aria-label="Additional workflow requirements"
          >
            <strong>Additional requirements</strong>
            {configuredStages
              .filter((stage) => !legacyStepForStage(stage))
              .map((stage) => (
                <button
                  key={stage.id}
                  type="button"
                  className="button secondary"
                  aria-current={
                    configuredStageId === stage.id ? "step" : undefined
                  }
                  onClick={() => void selectConfiguredStage(stage)}
                >
                  {stage.title}
                  {completionByStageId[stage.id] ? " · Complete" : ""}
                </button>
              ))}
          </nav>
        )}
      {!handoffDemo &&
        showingCustomStage &&
        flowInstance &&
        activeConfiguredStage && (
          <section
            className="workflow-live-step"
            aria-label={activeConfiguredStage.title}
          >
            <QuoteFlowRenderer
              definition={flowInstance.definition}
              audience="both"
              mode="staff"
              activeStageId={activeConfiguredStage.id}
              values={flowValues}
              resolveCondition={resolveFlowCondition}
              showNavigation={false}
              showFooter={false}
              blockFilter={(block) =>
                block.type !== "staff_information" || canViewStaffFlowContent
              }
              renderBlock={(block) => {
                if (block.type === "contact_fields")
                  return (
                    <div className="workflow-configured-object">
                      <dl>
                        <div>
                          <dt>Name</dt>
                          <dd>{quote.client || "Not selected"}</dd>
                        </div>
                        <div>
                          <dt>Email</dt>
                          <dd>{quote.clientEmail || "Not provided"}</dd>
                        </div>
                        <div>
                          <dt>Phone</dt>
                          <dd>{quote.clientPhone || "Not provided"}</dd>
                        </div>
                      </dl>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => onEdit({ kind: "quote", entity: quote })}
                      >
                        <Pencil size={15} /> Edit contact
                      </button>
                    </div>
                  );
                if (block.type === "project_fields")
                  return (
                    <div className="workflow-configured-object">
                      <dl>
                        <div>
                          <dt>Project</dt>
                          <dd>{quote.name || "Untitled quote"}</dd>
                        </div>
                        <div>
                          <dt>Type</dt>
                          <dd>{quote.category || "Not selected"}</dd>
                        </div>
                        <div>
                          <dt>Address</dt>
                          <dd>{quote.address || "Not provided"}</dd>
                        </div>
                      </dl>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => onEdit({ kind: "quote", entity: quote })}
                      >
                        <Pencil size={15} /> Edit project
                      </button>
                    </div>
                  );
                if (block.type === "quote_items")
                  return scopeLocked ? (
                    <table
                      className="scope-table"
                      aria-label={
                        signedScope
                          ? "Signed quote scope"
                          : "Accepted quote scope"
                      }
                    >
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th>Price</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeItems.map((item) => (
                          <tr key={item.id}>
                            <td>
                              <strong>{item.title}</strong>
                              {item.details && <small>{item.details}</small>}
                            </td>
                            <td>{regional.money(item.estimate)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <ScopeTable
                      items={items}
                      workspace={workspace}
                      pricebookEnabled={
                        config.features.priceBook &&
                        config.quotePreferences.showPriceBookPicker
                      }
                      demoPricebook={demo}
                      showInternalCosts={
                        config.quotePreferences.showInternalCosts
                      }
                      inline
                      compactQuoteRows
                      showStatus={false}
                      projectId={quote.id}
                      defaultSectionName={DEFAULT_QUOTE_PROJECT_NAME}
                      onSave={(data, item) => onSave("scope", data, item)}
                      onReorder={onReorderScope}
                      onBulkPrice={onPriceScope}
                      onRefresh={onSent}
                      onDelete={(item) => onDelete("scope", item)}
                    />
                  );
                if (block.type === "scope_of_work")
                  return (
                    <div className="workflow-configured-copy">
                      <p>
                        {quote.description || "No scope summary added yet."}
                      </p>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => onEdit({ kind: "quote", entity: quote })}
                      >
                        <Pencil size={15} /> Edit scope
                      </button>
                    </div>
                  );
                if (block.type === "notes")
                  return (
                    <div className="workflow-configured-copy">
                      <p>{quote.quoteNotes || "No notes added yet."}</p>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => onEdit({ kind: "quote", entity: quote })}
                      >
                        <Pencil size={15} /> Edit notes
                      </button>
                    </div>
                  );
                if (block.type === "photos_attachments")
                  return (
                    <div className="workflow-configured-files">
                      <QuotePhotosPanel
                        quote={quote}
                        files={files}
                        demo={demo}
                        onSave={(photos) =>
                          onSave(
                            "quote",
                            { ...quote, quotePhotos: photos },
                            quote,
                          )
                        }
                        onUpload={(file) => onUpload(file, quote.id)}
                        onDelete={(file) => onDelete("attachment", file)}
                        admin={user.role === "admin"}
                      />
                      <FilesPanel
                        files={files.filter(
                          (file) => !file.mime.startsWith("image/"),
                        )}
                        admin={user.role === "admin"}
                        demo={demo}
                        hideEmpty
                        onUpload={async (file) => {
                          await onUpload(file, quote.id);
                        }}
                        onDelete={(file) => onDelete("attachment", file)}
                      />
                    </div>
                  );
                if (block.type === "delivery_controls")
                  return (
                    <div className="workflow-configured-delivery">
                      <div>
                        <strong>
                          {quote.quoteSentAt
                            ? `Customer packet sent to ${quote.clientEmail}`
                            : "Ready to send"}
                        </strong>
                        <span>
                          {quote.quoteSentAt
                            ? "The documents are available in the customer portal."
                            : "The quote PDF and a secure customer portal link will be shared."}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="button primary"
                        disabled={
                          !quote.clientEmail ||
                          sendBusy ||
                          signedScope ||
                          mailConnectionLoading ||
                          !mailReady
                        }
                        onClick={() => void sendCustomerPortal()}
                      >
                        <Mail size={15} />
                        {quote.quoteSentAt
                          ? "Resend customer packet"
                          : "Send customer packet"}
                      </button>
                      <ConnectionRequirement
                        capability={mailCapability}
                        loading={mailConnectionLoading}
                        compact
                      />
                      <a
                        className="button secondary"
                        href={`/api/quotes/${encodeURIComponent(quote.id)}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Download size={15} /> Preview PDF
                      </a>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={portalBusy}
                        onClick={() => void copyPortalLink()}
                      >
                        <Copy size={15} />
                        {portalBusy ? "Copying…" : "Copy portal link"}
                      </button>
                    </div>
                  );
                if (block.type === "custom_file")
                  return (
                    <QuoteFlowFileControl
                      value={flowValues[block.id]}
                      busy={flowValueBusy === block.id}
                      onUpload={(file) => uploadFlowFile(block.id, file)}
                    />
                  );
                const blockTemplateId =
                  typeof block.config.templateId === "string"
                    ? block.config.templateId
                    : null;
                if (
                  ["uploaded_pdf", "generated_document"].includes(block.type) &&
                  blockTemplateId
                )
                  return (
                    <AgreementPacketPanel
                      quote={quote}
                      user={user}
                      businessName={config.profile.name}
                      demo={demo}
                      fixedTemplateId={blockTemplateId}
                      heading={block.label}
                      flowResponses={flowValues}
                    />
                  );
                const methods = Array.isArray(block.config.methods)
                  ? block.config.methods.map(String)
                  : ["remote", "onsite", "in_person"];
                const signatureValue = flowValues[block.id] as
                  Record<string, unknown> | undefined;
                if (block.type === "internal_approval") {
                  if (signatureValue?.approved)
                    return (
                      <div className="success">
                        <Check size={15} /> Approved by{" "}
                        {String(
                          signatureValue.approvedBy || "authorized staff",
                        )}
                      </div>
                    );
                  return (
                    <button
                      type="button"
                      className="button primary"
                      disabled={flowValueBusy === block.id}
                      onClick={() => void saveFlowValue(block.id, true)}
                    >
                      {flowValueBusy === block.id
                        ? "Approving…"
                        : "Approve step"}
                    </button>
                  );
                }
                if (block.type === "project_conversion")
                  return (
                    <button
                      type="button"
                      className="button primary"
                      disabled={flowValueBusy === block.id}
                      onClick={() =>
                        void convertConfiguredFlowToProject(block.id)
                      }
                    >
                      {flowValueBusy === block.id
                        ? "Creating project…"
                        : "Create project"}
                    </button>
                  );
                if (block.type === "deposit_collection")
                  return (
                    <QuoteFlowPaymentControl
                      block={block}
                      value={flowValues[block.id]}
                      quoteTotal={finances.total}
                      locale={config.regional.locale}
                      currency={config.regional.currency}
                      busy={flowValueBusy === block.id}
                      staff
                      onRecord={(input) =>
                        recordConfiguredFlowPayment(block.id, input)
                      }
                    />
                  );
                if (
                  ["signature", "initials"].includes(block.type) &&
                  signatureValue?.method === "agreement_packet"
                )
                  return (
                    <div className="success">
                      <Check size={15} /> Completed in the signed agreement
                      packet.
                    </div>
                  );
                if (
                  ["signature", "initials"].includes(block.type) &&
                  ((methods.includes("in_person") && canMarkInPerson) ||
                    (methods.includes("on_behalf") && canSignOnBehalf))
                )
                  return (
                    <QuoteFlowInPersonControl
                      block={block}
                      value={flowValues[block.id]}
                      busy={flowValueBusy === block.id}
                      onComplete={(input) =>
                        markFlowSignedInPerson(block.id, input)
                      }
                      canSignOnBehalf={
                        methods.includes("on_behalf") && canSignOnBehalf
                      }
                      onSignOnBehalf={(input) =>
                        signFlowOnBehalf(block.id, input)
                      }
                    />
                  );
                if (
                  ["signature", "initials"].includes(block.type) &&
                  activeAgreementTemplateId
                )
                  return (
                    <div className="alert">
                      This field is completed through the private agreement link
                      created in the document step.
                    </div>
                  );
                return undefined;
              }}
              onValue={(block, value) => {
                if (
                  activeConfiguredStage.audience !== "customer" &&
                  block.audience !== "customer"
                )
                  void saveFlowValue(block.id, value);
              }}
            />
            {flowValueBusy && (
              <p className="muted-note" role="status">
                Saving response…
              </p>
            )}
            {flowInstance.events?.some(
              (event) => event.stageId === activeConfiguredStage.id,
            ) && (
              <details className="workflow-flow-audit">
                <summary>Step history</summary>
                {flowInstance.events
                  .filter((event) => event.stageId === activeConfiguredStage.id)
                  .map((event) => (
                    <div key={event.id}>
                      <strong>{event.eventType.replaceAll("_", " ")}</strong>
                      <span>{event.actorName || "System"}</span>
                      <time dateTime={event.createdAt}>
                        {regional.dateTime(event.createdAt)}
                      </time>
                    </div>
                  ))}
              </details>
            )}
          </section>
        )}
      {(handoffDemo || showQuoteStage) && quote.description && (
        <section className="content-section">
          <div className="section-heading">
            <h2>Scope brief</h2>
          </div>
          <p className="scope-description">{quote.description}</p>
        </section>
      )}
      {(handoffDemo || showQuoteStage) && (
        <section className="content-section" id="quote-items-section">
          <div className="section-heading">
            <div>
              <h2>Items, costs & pricing</h2>
              <p>
                {scopeLocked
                  ? signedScope
                    ? "Signed scope is locked."
                    : "Accepted scope is saved. Change status to Draft to revise the quote."
                  : "Edit a row, or drag its handle to change the quote order."}
              </p>
            </div>
          </div>
          <div className={displayStyles.bar}>
            <label className={displayStyles.field}>
              <span>Customer pricing display</span>
              <select
                value={resolveQuotePriceDisplay(
                  quote,
                  config.quotePreferences.showCustomerLineItemPrices,
                )}
                disabled={busy || scopeLocked}
                onChange={(event) =>
                  void change(async () => {
                    await onSave(
                      "quote",
                      { ...quote, priceDisplay: event.target.value },
                      quote,
                    );
                    await onSent();
                  })
                }
              >
                {quotePriceDisplayOptions.map((option) => (
                  <option value={option.value} key={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <span className={displayStyles.description}>
              {
                quotePriceDisplayOptions.find(
                  (option) =>
                    option.value ===
                    resolveQuotePriceDisplay(
                      quote,
                      config.quotePreferences.showCustomerLineItemPrices,
                    ),
                )?.description
              }
            </span>
            {!demo && (
              <button
                type="button"
                className="button secondary"
                onClick={() => setPreviewOpen(true)}
              >
                Preview customer PDF
              </button>
            )}
          </div>
          {scopeLocked ? (
            <table
              className="scope-table"
              aria-label={
                signedScope ? "Signed quote scope" : "Accepted quote scope"
              }
            >
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Price</th>
                </tr>
              </thead>
              <tbody>
                {activeItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.title}</strong>
                      {item.details && <small>{item.details}</small>}
                    </td>
                    <td>{regional.money(item.estimate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <ScopeTable
              items={items}
              workspace={workspace}
              pricebookEnabled={
                config.features.priceBook &&
                config.quotePreferences.showPriceBookPicker
              }
              demoPricebook={demo}
              showInternalCosts={config.quotePreferences.showInternalCosts}
              inline
              compactQuoteRows
              showStatus={false}
              projectId={quote.id}
              defaultSectionName={DEFAULT_QUOTE_PROJECT_NAME}
              onSave={(data, item) => onSave("scope", data, item)}
              onReorder={onReorderScope}
              onBulkPrice={onPriceScope}
              onRefresh={onSent}
              onDelete={(item) => onDelete("scope", item)}
            />
          )}
        </section>
      )}
      {!handoffDemo && showAgreementStage && (
        <section
          className="workflow-live-step"
          aria-label={
            combinedDocumentsStage ? "Documents" : "Agreement details"
          }
        >
          <header>
            <span className="project-handoff-eyebrow">Step 2</span>
            <h2>
              {combinedDocumentsStage ? "Documents" : "Agreement details"}
            </h2>
            <p>
              {combinedDocumentsStage
                ? "Confirm the agreement details and add the company signature before sharing the documents with the customer."
                : "Confirm payment milestones, contract terms, dates, and parties before anything is sent for signature."}
            </p>
          </header>
          {(combinedDocumentsStage ? companyApprovalPanel : agreementPanel) || (
            <div className="alert">Add at least one quote item first.</div>
          )}
          <footer>
            <button
              type="button"
              className="button secondary"
              onClick={() => setWorkflowStep("quote")}
            >
              Back to quote
            </button>
            <button
              type="button"
              className="button primary"
              disabled={
                combinedDocumentsStage
                  ? !companyApprovalReady
                  : requiresAgreement && !agreementDetailsReady
              }
              onClick={() =>
                setWorkflowStep(combinedDocumentsStage ? "customer" : "company")
              }
            >
              {combinedDocumentsStage
                ? "Continue to customer signatures"
                : "Continue to company signatures"}
            </button>
          </footer>
        </section>
      )}
      {!handoffDemo && showCompanyStage && (
        <section className="workflow-live-step" aria-label="Company signatures">
          <header>
            <span className="project-handoff-eyebrow">Step 3</span>
            <h2>Company signatures</h2>
            <p>
              Review the agreement snapshot and sign as the company
              representative before sharing anything with the customer.
            </p>
          </header>
          {companyApprovalPanel || (
            <div className="alert">Complete agreement details first.</div>
          )}
          <footer>
            <button
              type="button"
              className="button secondary"
              onClick={() => setWorkflowStep("agreement")}
            >
              Back to agreement details
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!companyApprovalReady}
              onClick={() => setWorkflowStep("customer")}
            >
              Continue to customer signatures
            </button>
          </footer>
        </section>
      )}
      {!handoffDemo && showDocuments && (
        <>
          {config.features.agreements && (
            <QuotePaperworkPanel
              quote={quote}
              user={user}
              demo={demo}
              canManage={
                user.group === "owner" ||
                config.rolePermissions[user.group].includes("agreements.manage")
              }
              onRefresh={onSent}
            />
          )}
          {(quote.quoteAcceptance || quote.msaAgreement) && (
            <details className="paperwork-legacy">
              <summary>Previously prepared documents</summary>
              <p>
                Existing signed copies and agreements remain available here.
              </p>
              {(quote.quoteAcceptance || quote.msaAgreement) && (
                <QuoteSigningPanel
                  compact
                  quote={quote}
                  document={quoteSigningDocument}
                  companyReady
                  businessName={config.profile.name}
                  demo={demo}
                  onSent={onSent}
                  onPreview={() => setPreviewOpen(true)}
                  onEditData={() => onEdit({ kind: "quote", entity: quote })}
                />
              )}
              {quote.msaAgreement && (
                <>
                  <MsaSigningPanel
                    compact
                    quote={quote}
                    signerName={user.name}
                    document={agreementSigningDocument}
                    onSent={onSent}
                    demo={demo}
                  />
                  <button
                    className="button secondary"
                    onClick={() => setPreparingAgreement(true)}
                  >
                    Agreement details
                  </button>
                </>
              )}
            </details>
          )}
          {preparingAgreement && (
            <DocumentPreparationDialog
              prepared={Boolean(quote.msaAgreement)}
              onClose={() => setPreparingAgreement(false)}
            >
              {companyApprovalPanel}
            </DocumentPreparationDialog>
          )}
        </>
      )}
      {!handoffDemo && !unifiedDocuments && showCustomerStage && (
        <section
          className="workflow-live-step"
          aria-label="Customer signatures"
        >
          <header>
            <span className="project-handoff-eyebrow">
              Step {configuredStepNumber("customer", 4)}
            </span>
            <h2>Customer signatures</h2>
            <p>
              Share one customer packet and complete every required customer
              signature.
            </p>
          </header>
          <SigningPacketSummary
            packet={signingPacket}
            actions={
              <div className="workflow-packet-link-action">
                <button
                  type="button"
                  className="button secondary"
                  disabled={portalBusy}
                  onClick={() => void copyPortalLink()}
                >
                  <Copy size={15} aria-hidden="true" />
                  {portalBusy ? "Copying…" : "Copy portal link"}
                </button>
                {portalMessage && <span role="status">{portalMessage}</span>}
              </div>
            }
          />
          <div
            className="workflow-document-stack"
            aria-label="Quote completion workflow"
          >
            {showQuoteDocument && (
              <DocumentSigningPanel
                document={quoteSigningDocument}
                step={1}
                onEditData={() => onEdit({ kind: "quote", entity: quote })}
                secondaryActions={
                  <>
                    <a
                      href={
                        quoteSigningDocument.viewHref ||
                        `/api/quotes/${encodeURIComponent(quote.id)}/pdf`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Preview document
                    </a>
                    <a
                      href={`/api/quotes/${encodeURIComponent(quote.id)}/pdf`}
                      download
                    >
                      Download PDF
                    </a>
                  </>
                }
              />
            )}
            {showAgreementDocument && (
              <MsaSigningPanel
                quote={quote}
                signerName={user.name}
                document={agreementSigningDocument}
                onSent={onSent}
                onEditData={() => onEdit({ kind: "quote", entity: quote })}
                demo={demo}
              />
            )}
          </div>
          <footer>
            <button
              type="button"
              className="button secondary"
              onClick={() =>
                setWorkflowStep(
                  combinedDocumentsStage ? "agreement" : "company",
                )
              }
            >
              {combinedDocumentsStage
                ? "Back to Documents"
                : "Back to company approval"}
            </button>
            <button
              type="button"
              className="button primary"
              disabled={signingPacket.status !== "completed"}
              onClick={() => setWorkflowStep("deposit")}
            >
              Continue to deposit
            </button>
          </footer>
        </section>
      )}
      {!handoffDemo &&
        showDepositStage &&
        (!unifiedDocuments || requiresPayment) && (
          <section className="workflow-live-step" aria-label="Deposit">
            <header>
              <span className="project-handoff-eyebrow">
                {unifiedDocuments
                  ? "After signing"
                  : `Step ${configuredStepNumber("deposit", 5)}`}
              </span>
              <h2>Deposit</h2>
              <p>
                Collect the configured deposit online or record an offline
                payment before creating the project.
              </p>
            </header>
            {showDepositObject && (
              <section
                id="quote-deposit-step"
                className={`workflow-completion-panel workflow-document-panel workflow-deposit-step ${readyForProjects ? "is-complete" : "is-waiting"}`}
                aria-label="Deposit status"
              >
                <header>
                  <div className="workflow-document-marker">
                    <span
                      className={`workflow-document-step ${readyForProjects ? "is-complete" : ""}`}
                    >
                      {readyForProjects ? (
                        <Check size={14} aria-hidden="true" />
                      ) : unifiedDocuments ? (
                        <CreditCard size={14} aria-hidden="true" />
                      ) : (
                        configuredStepNumber("deposit", 5)
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="project-handoff-eyebrow">Payment</span>
                    <h3>
                      {readyForProjects
                        ? "Deposit received"
                        : signedMsa
                          ? "Deposit ready to collect"
                          : "Available after the required documents are signed"}
                    </h3>
                    <p>
                      {readyForProjects
                        ? "The required deposit has been recorded."
                        : signedMsa
                          ? `${regional.money(dueCents / 100)} remains due before scheduling.`
                          : "Complete the required documents before collecting the deposit."}
                    </p>
                  </div>
                </header>
                {signedMsa &&
                  dueCents > 0 &&
                  user.role === "admin" &&
                  !demo && (
                    <form
                      className="workflow-deposit-form"
                      onSubmit={(event) => void recordCheck(event)}
                    >
                      <p>
                        Record a check after it is received. The customer can
                        also pay online from the signed agreement.
                      </p>
                      <label>
                        Check amount ($)
                        <input
                          name="amount"
                          type="number"
                          min="0.01"
                          max={(dueCents / 100).toFixed(2)}
                          step="0.01"
                          placeholder={(dueCents / 100).toFixed(2)}
                          required
                          disabled={checkBusy}
                        />
                      </label>
                      <label>
                        Check number (optional)
                        <input
                          name="checkReference"
                          maxLength={100}
                          disabled={checkBusy}
                        />
                      </label>
                      <button
                        type="submit"
                        className="button primary"
                        disabled={checkBusy}
                      >
                        {checkBusy ? "Recording…" : "Record received check"}
                      </button>
                      {checkError && (
                        <p role="alert" className="alert">
                          {checkError}
                        </p>
                      )}
                    </form>
                  )}
              </section>
            )}
            {!unifiedDocuments && (
              <footer>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setWorkflowStep("customer")}
                >
                  Back to customer completion
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={!readyForProjects}
                  onClick={() => setWorkflowStep("project")}
                >
                  Continue to project
                </button>
              </footer>
            )}
          </section>
        )}
      {!handoffDemo && showProjectStage && (
        <section
          className="workflow-live-step"
          aria-label="Create project"
          id="quote-project-step"
        >
          <header>
            <span className="project-handoff-eyebrow">
              {unifiedDocuments
                ? "Project handoff"
                : `Step ${configuredStepNumber("project", 6)}`}
            </span>
            <h2>Create project</h2>
            <p>
              The completed quote, required documents, payments, customer,
              files, and items will move together into Projects.
            </p>
          </header>
          <div className="workflow-project-review">
            <div>
              <span>Project</span>
              <strong>{quote.name}</strong>
              <small>{quote.address}</small>
            </div>
            <div>
              <span>Customer</span>
              <strong>{quote.client}</strong>
              <small>{quote.clientEmail}</small>
            </div>
            <div>
              <span>Contract</span>
              <strong>
                {regional.money(quote.contractPrice || finances.total)}
              </strong>
              <small>{activeItems.length} items ready for Planning</small>
            </div>
          </div>
          <ul className="workflow-project-items" aria-label="Project items">
            {activeItems.map((item, index) => (
              <li key={item.id}>
                <span>{index + 1}</span>
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.sectionName || quote.category}</small>
                </div>
                <Check size={15} aria-label="Ready" />
              </li>
            ))}
          </ul>
          <footer>
            {!unifiedDocuments && (
              <button
                type="button"
                className="button secondary"
                onClick={() => setWorkflowStep("deposit")}
              >
                Back to deposit
              </button>
            )}
            <button
              type="button"
              className="button primary"
              disabled={busy || !readyForProjects}
              onClick={() => void change(() => onAccept(quote))}
            >
              <Check size={16} /> {busy ? "Creating…" : "Create project"}
            </button>
          </footer>
        </section>
      )}
      {(handoffDemo || showQuoteStage) && (
        <section className="content-section">
          <div className="section-heading">
            <div>
              <h2>Quote photos</h2>
              <p>
                Choose before and example photos to show your customer, or
                create a finished concept.
              </p>
              {quote.quoteSentAt && (
                <p>Resend the quote to update photos in the customer copy.</p>
              )}
            </div>
          </div>
          <QuotePhotosPanel
            quote={quote}
            files={files}
            demo={demo}
            onSave={(photos) =>
              onSave("quote", { ...quote, quotePhotos: photos }, quote)
            }
            onUpload={(file) => onUpload(file, quote.id)}
            onDelete={(file) => onDelete("attachment", file)}
            admin={user.role === "admin"}
          />
          <FilesPanel
            files={files.filter((file) => !file.mime.startsWith("image/"))}
            admin={user.role === "admin"}
            demo={demo}
            hideEmpty
            onUpload={async (file) => {
              await onUpload(file, quote.id);
            }}
            onDelete={(file) => onDelete("attachment", file)}
          />
        </section>
      )}
      {!demo && showQuoteStage && (
        <RoomScansPanel quoteId={quote.id} readOnly={scopeLocked} />
      )}
    </div>
  );
}
