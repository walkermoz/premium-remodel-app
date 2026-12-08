"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  FileSpreadsheet,
  Eye,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { emailPreviewHtml } from "@/lib/email-template";
import {
  renderMarketingMessage,
  marketingDeliveryFormat,
} from "@/lib/marketing-message";
import {
  marketingCsvRecipients,
  uniqueMarketingRecipients,
  type MarketingRecipientRow,
} from "@/lib/marketing-recipients";
import MarketingCampaignRecipients from "./marketing-campaign-recipients";
import { addMarketingSenderName } from "@/lib/marketing-signoff";
import {
  parseMarketingCsv,
  suggestedEmailColumn,
  type MarketingCsv,
} from "@/lib/marketing-csv";
import type {
  MarketingCampaign,
  MarketingDelivery,
  MarketingEmailFormat,
} from "@/lib/marketing-types";
import styles from "./marketing-panel.module.css";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fieldValue(fields: Record<string, string>, names: string[]) {
  const entry = Object.entries(fields).find(([key]) =>
    names.includes(key.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
  return entry?.[1] || "";
}

export function IndividualComposer({
  demo,
  aiReady,
  onBack,
  onCreate,
}: {
  demo: boolean;
  aiReady: boolean;
  onBack: () => void;
  onCreate: (input: {
    name: string;
    brief: string;
    senderName: string;
    rows: Array<{ email: string; fields: Record<string, string> }>;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [brief, setBrief] = useState(
    "Introduce our company to these local businesses. Make each note specific to the information in its row, briefly explain how our services could help, and invite a reply if they have an upcoming project.",
  );
  const [senderName, setSenderName] = useState("");
  const [csv, setCsv] = useState<MarketingCsv | null>(null);
  const [fileName, setFileName] = useState("");
  const [emailColumn, setEmailColumn] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const rows = useMemo(() => {
    if (!csv || !emailColumn) return [];
    return csv.rows.map((row) => ({
      ...row,
      email: (row.fields[emailColumn] || "").trim().toLowerCase(),
    }));
  }, [csv, emailColumn]);
  const invalid = rows.filter((row) => !emailPattern.test(row.email));
  const duplicateCount = uniqueMarketingRecipients(rows).duplicates;

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > 1_000_000) {
      setError("Choose a CSV under 1 MB with up to 500 companies.");
      return;
    }
    try {
      const parsed = parseMarketingCsv(await file.text());
      setCsv(parsed);
      setFileName(file.name);
      setEmailColumn(suggestedEmailColumn(parsed.headers));
    } catch (cause) {
      setCsv(null);
      setError(cause instanceof Error ? cause.message : "Could not read CSV.");
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(
      new Blob(["email,company_name,contact_name,website,notes\r\n"], {
        type: "text/csv",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "individual-outreach-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importRows() {
    if (!rows.length || invalid.length) return;
    setWorking(true);
    setError("");
    try {
      await onCreate({
        name,
        brief,
        senderName,
        rows: uniqueMarketingRecipients(
          marketingCsvRecipients(csv!, emailColumn),
        ).rows,
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not import CSV.",
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className={styles.workspace}>
      <div className={styles.sectionTop}>
        <div>
          <h2>Individual send</h2>
          <p>
            Import company details, generate one note per row, review every
            draft, then send.
          </p>
        </div>
        <button className="button secondary" onClick={onBack}>
          <ArrowLeft size={15} /> Back
        </button>
      </div>
      {!aiReady && !demo && (
        <div className={styles.error}>
          OpenRouter is not connected for AI writing. Ask a platform
          administrator to configure the key before importing.
        </div>
      )}
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      <div className={styles.individualForm}>
        <div className={styles.individualFields}>
          <label>
            Campaign name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Local business introductions"
              maxLength={120}
            />
          </label>
          <label>
            What should the notes say?
            <textarea
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              rows={6}
              maxLength={2000}
            />
            <small>
              OpenRouter uses this brief and each row’s values. It will not send
              emails during generation.
            </small>
          </label>
          <label>
            Sign off as
            <input
              value={senderName}
              onChange={(event) => setSenderName(event.target.value)}
              placeholder="Your name"
              maxLength={120}
            />
            <small>
              We add this name after each personalized email’s closing line.
            </small>
          </label>
          <div className={styles.uploadBox}>
            <FileSpreadsheet size={24} />
            <strong>{fileName || "Upload company CSV"}</strong>
            <span>
              One company per row. Include an email column, then any details you
              want the AI to use.
            </span>
            <label className="button secondary">
              <Upload size={14} /> Choose CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => void loadFile(event.target.files?.[0])}
                hidden
              />
            </label>
            <button className={styles.textAction} onClick={downloadTemplate}>
              Download sample column template
            </button>
          </div>
          {csv && (
            <div className={styles.csvMapping}>
              <label>
                Recipient email column
                <select
                  value={emailColumn}
                  onChange={(event) => setEmailColumn(event.target.value)}
                >
                  <option value="">Choose a column</option>
                  {csv.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
              <span>
                {csv.rows.length} rows · {csv.headers.length} columns ·{" "}
                {invalid.length} invalid emails · {duplicateCount} duplicates
              </span>
              <div className={styles.csvColumns}>
                {csv.headers.map((header) => (
                  <span key={header}>{header}</span>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className={styles.csvPreview}>
          <span className={styles.overline}>IMPORT PREVIEW</span>
          <h3>
            {csv
              ? `${rows.length} company ${rows.length === 1 ? "row" : "rows"}`
              : "Your spreadsheet"}
          </h3>
          <p>
            Recommended columns: email, company name, contact name, website, and
            a short note about the business. Any additional columns become
            context for the draft.
          </p>
          {rows.length ? (
            <div className={styles.csvRows}>
              {rows.slice(0, 8).map((row) => (
                <div key={row.rowNumber}>
                  <strong>
                    {fieldValue(row.fields, [
                      "companyname",
                      "company",
                      "businessname",
                    ]) || `Row ${row.rowNumber}`}
                  </strong>
                  <span>{row.email || "Missing email"}</span>
                </div>
              ))}
              {rows.length > 8 && (
                <small>And {rows.length - 8} more rows</small>
              )}
            </div>
          ) : (
            <div className={styles.csvPlaceholder}>
              Choose a CSV to preview recipients before importing.
            </div>
          )}
          <p className={styles.privacyNote}>
            Company details in each row are sent to OpenRouter for draft
            generation. Unsubscribed addresses are skipped. No email is sent
            until you approve drafts and start sending.
          </p>
        </div>
      </div>
      <div className={styles.importFooter}>
        <span>
          {invalid.length || duplicateCount
            ? invalid.length
              ? "Fix invalid email rows before continuing."
              : "Duplicate emails will be ignored automatically."
            : "You can edit every generated subject and message before sending."}
        </span>
        <button
          className="button primary"
          disabled={
            working ||
            !aiReady ||
            name.trim().length < 1 ||
            brief.trim().length < 20 ||
            !rows.length ||
            !!invalid.length
          }
          onClick={() => void importRows()}
        >
          {working ? "Importing…" : "Import and prepare drafts"}{" "}
          <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}

export function IndividualCampaignDetail({
  campaign,
  deliveries: sourceDeliveries,
  sender,
  senders,
  canConnectSender,
  businessName,
  demo,
  aiReady,
  sending,
  onBack,
  onSend,
  action,
  refresh,
}: {
  campaign: MarketingCampaign;
  deliveries: MarketingDelivery[];
  sender: string | null;
  senders: Array<{ email: string; kind: "company" | "marketing" }>;
  canConnectSender: boolean;
  businessName: string;
  demo: boolean;
  aiReady: boolean;
  sending: boolean;
  onBack: () => void;
  onSend: () => void;
  action: (payload: object) => Promise<unknown>;
  refresh: () => Promise<void>;
}) {
  const [demoAdded, setDemoAdded] = useState<MarketingDelivery[]>([]);
  const [demoFormat, setDemoFormat] = useState<MarketingEmailFormat | null>(
    null,
  );
  const [addMode, setAddMode] = useState<"manual" | "csv" | null>(null);
  const deliveries = demo
    ? [...sourceDeliveries, ...demoAdded]
    : sourceDeliveries;
  const displayedFormat = demoFormat || campaign.email_format || "branded";
  const [generating, setGenerating] = useState(false);
  const [working, setWorking] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState("");
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [promptDraft, setPromptDraft] = useState("");
  const [senderNameDraft, setSenderNameDraft] = useState("");
  const [demoPrompt, setDemoPrompt] = useState<string | null>(null);
  const [demoSenderName, setDemoSenderName] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const selectedIdRef = useRef("");
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const draftEdits = useRef(
    new Map<string, { subject: string; body: string }>(),
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [previewMode, setPreviewMode] = useState<"inspect" | "send" | null>(
    null,
  );
  const [previewId, setPreviewId] = useState("");
  const [preview, setPreview] = useState<{
    html: string;
    sender: string;
    recipient: string;
    subject: string;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const previewSequence = useRef(0);
  const generationRef = useRef(false);
  const selectedIndex = deliveries.findIndex(
    (delivery) => delivery.id === selectedId,
  );
  const selected = deliveries[selectedIndex];
  const nextDelivery =
    selectedIndex >= 0 ? deliveries[selectedIndex + 1] : undefined;
  const displayedPrompt =
    demo && demoPrompt !== null ? demoPrompt : campaign.body;
  const displayedSenderName =
    demo && demoSenderName !== null
      ? demoSenderName
      : campaign.sender_name || "";
  const queued = deliveries.filter(
    (delivery) => delivery.state === "needs_generation",
  ).length;
  const ready = deliveries.filter(
    (delivery) => delivery.state === "ready",
  ).length;
  const approved = deliveries.filter(
    (delivery) => delivery.state === "pending",
  ).length;
  const sentCount = deliveries.filter(
    (delivery) => delivery.state === "sent",
  ).length;
  const sendableCount = deliveries.filter(
    (delivery) => delivery.state === "pending",
  ).length;
  const pendingDeliveries = deliveries.filter(
    (delivery) => delivery.state === "pending",
  );
  const effectiveSender = campaign.sender_email || sender || "";
  const senderReady = senders.some((item) => item.email === effectiveSender);
  const failures = deliveries.filter(
    (delivery) => delivery.state === "generation_failed",
  ).length;
  const incomplete = deliveries.some((delivery) =>
    ["needs_generation", "generating", "ready", "generation_failed"].includes(
      delivery.state,
    ),
  );
  const canReview = campaign.state !== "completed";
  const selectedEditable =
    canReview &&
    selected !== undefined &&
    ["needs_generation", "ready", "generation_failed", "pending"].includes(
      selected.state,
    );

  function open(delivery: MarketingDelivery) {
    if (selected && selectedEditable) {
      draftEdits.current.set(selected.id, {
        subject: editSubject,
        body: editBody,
      });
    }
    const draft =
      canReview &&
      ["needs_generation", "ready", "generation_failed", "pending"].includes(
        delivery.state,
      )
        ? draftEdits.current.get(delivery.id)
        : undefined;
    selectedIdRef.current = delivery.id;
    setSelectedId(delivery.id);
    setEditSubject(draft?.subject ?? delivery.subject ?? "");
    setEditBody(
      draft?.body ??
        (delivery.body?.trim()
          ? addMarketingSenderName(
              delivery.body,
              ["sending", "sent", "failed", "unknown"].includes(delivery.state)
                ? delivery.sender_name
                : displayedSenderName,
            )
          : ""),
    );
    setError("");
  }

  async function showPreview(
    mode: "inspect" | "send",
    delivery: MarketingDelivery,
    draft?: { subject: string; body: string },
  ) {
    const sequence = ++previewSequence.current;
    setPreviewMode(mode);
    setPreviewId(delivery.id);
    setPreview(null);
    setPreviewError("");
    setPreviewBusy(true);
    try {
      const result = demo
        ? (() => {
            const subject = draft?.subject || delivery.subject || "";
            const message = draft?.body || delivery.body || "";
            const html = renderMarketingMessage(
              {
                sender: effectiveSender,
                recipient: delivery.recipient_email,
                businessName,
                subject,
                body: addMarketingSenderName(
                  message,
                  ["sending", "sent", "failed", "unknown"].includes(
                    delivery.state,
                  )
                    ? delivery.sender_name
                    : displayedSenderName,
                ),
                emailFormat: marketingDeliveryFormat(
                  delivery.state,
                  delivery.email_format,
                  displayedFormat,
                ),
                logoUrl: new URL(
                  "/images/logo.png",
                  window.location.origin,
                ).toString(),
                website: "https://premiumremodel.com",
                phone: "(919) 454-4012",
              },
              true,
            ).html;
            return {
              html,
              sender: effectiveSender,
              recipient: delivery.recipient_email,
              subject,
            };
          })()
        : ((await action({
            action: "preview",
            campaignId: campaign.id,
            deliveryId: delivery.id,
            ...draft,
          })) as {
            html: string;
            sender: string;
            recipient: string;
            subject: string;
          });
      if (sequence === previewSequence.current) setPreview(result);
    } catch (cause) {
      if (sequence === previewSequence.current)
        setPreviewError(
          cause instanceof Error ? cause.message : "Could not preview email.",
        );
    } finally {
      if (sequence === previewSequence.current) setPreviewBusy(false);
    }
  }

  function closePreview() {
    previewSequence.current++;
    setPreviewMode(null);
    setPreview(null);
  }

  async function generate() {
    if (demo || generating) return;
    generationRef.current = true;
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      for (let index = 0; index <= 500 && generationRef.current; index++) {
        const result = (await action({
          action: "generateNext",
          campaignId: campaign.id,
        })) as { outcome: string; recipient?: string };
        if (result.outcome === "complete") {
          setNotice("Draft generation finished. Review the messages below.");
          break;
        }
        if (result.outcome === "failed") {
          setError(
            `OpenRouter could not draft ${result.recipient}. Fix or retry that row, then continue.`,
          );
          break;
        }
        if (result.outcome === "busy") {
          setNotice("Another draft is being generated. Refresh to see it.");
          break;
        }
        if (index % 3 === 2) await refresh();
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Draft generation paused.",
      );
    } finally {
      generationRef.current = false;
      setGenerating(false);
      await refresh();
    }
  }

  async function mutate(payload: object, message: string) {
    if (demo) {
      setNotice("Sample mode does not save drafts.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      await action(payload);
      await refresh();
      setNotice(message);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update draft.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function addRecipients(rows: MarketingRecipientRow[]) {
    setWorking(true);
    try {
      let result: { added: number; duplicates: number; suppressed: number };
      if (demo) {
        const unique = uniqueMarketingRecipients(
          rows,
          deliveries.map((row) => row.recipient_email),
        );
        if (deliveries.length + unique.rows.length > 500)
          throw new Error("Campaigns support up to 500 contacts.");
        setDemoAdded((previous) => [
          ...previous,
          ...unique.rows.map((row) => ({
            id: crypto.randomUUID(),
            campaign_id: campaign.id,
            recipient_email: row.email,
            recipient_name: row.fields.contact_name || "",
            fields: row.fields,
            subject: null,
            body: null,
            sender_email: null,
            sender_name: null,
            approved_at: null,
            state: "needs_generation" as const,
            error: null,
            completed_at: null,
          })),
        ]);
        result = {
          added: unique.rows.length,
          duplicates: unique.duplicates,
          suppressed: 0,
        };
      } else {
        result = (await action({
          action: "addIndividualRecipients",
          campaignId: campaign.id,
          rows,
        })) as typeof result;
        await refresh();
      }
      setNotice(
        `Added ${result.added} contacts. ${result.duplicates} duplicates ignored. ${result.suppressed} unsubscribed addresses excluded.`,
      );
    } finally {
      setWorking(false);
    }
  }

  async function savePrompt() {
    const brief = promptDraft.trim();
    const senderName = senderNameDraft.trim();
    if (brief.length < 20 || brief.length > 2_000) return;
    if (demo) {
      setDemoPrompt(brief);
      setDemoSenderName(senderName);
      setEditingPrompt(false);
      setNotice("Sample prompt updated for this preview only.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      await action({
        action: "updateIndividualBrief",
        campaignId: campaign.id,
        brief,
        senderName,
      });
      await refresh();
      setEditingPrompt(false);
      setNotice(
        "Prompt and sender name saved. The name appears on unsent emails; existing draft text stays as it is.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save prompt.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function regenerate(delivery: MarketingDelivery) {
    if (demo || working || generating || sending) return;
    setRegeneratingId(delivery.id);
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = (await action({
        action: "regenerateIndividual",
        campaignId: campaign.id,
        deliveryId: delivery.id,
      })) as { outcome: string; subject?: string; body?: string };
      await refresh();
      if (result.outcome === "generated" && result.subject && result.body) {
        draftEdits.current.delete(delivery.id);
        if (selectedIdRef.current === delivery.id) {
          setEditSubject(result.subject);
          setEditBody(result.body);
        }
        setNotice("New draft ready. Review and approve it before sending.");
      } else if (result.outcome === "failed") {
        setError(
          "OpenRouter could not regenerate this row. The previous text is still available to edit or approve.",
        );
      } else {
        setNotice("This row is already being generated. Refresh to review it.");
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not regenerate draft.",
      );
      await refresh();
    } finally {
      setRegeneratingId("");
      setWorking(false);
    }
  }

  return (
    <div className={styles.campaignWorkspace}>
      <div className={styles.campaignHeader}>
        <div>
          <span className={styles.overline}>INDIVIDUAL EMAIL CAMPAIGN</span>
          <h1>{campaign.subject}</h1>
        </div>
        <div className={styles.campaignHeaderActions}>
          <span className={styles.campaignState}>
            {campaign.state.replaceAll("_", " ")}
          </span>
          <button
            type="button"
            className={styles.refresh}
            aria-label="Refresh campaign"
            onClick={() => void refresh()}
            disabled={working || sending || generating}
          >
            <RefreshCw size={15} />
          </button>
          <button className="button secondary small-button" onClick={onBack}>
            <ArrowLeft size={15} /> All campaigns
          </button>
        </div>
      </div>
      <section
        className={styles.campaignInstructions}
        aria-label="Campaign instructions"
      >
        <div className={styles.instructionsHeader}>
          <button
            type="button"
            className={styles.instructionsToggle}
            aria-expanded={instructionsOpen || editingPrompt}
            aria-controls="campaign-instructions"
            onClick={() => setInstructionsOpen(!instructionsOpen)}
            disabled={editingPrompt}
          >
            <ChevronDown
              size={16}
              className={
                instructionsOpen || editingPrompt
                  ? styles.instructionsExpanded
                  : ""
              }
            />
            <strong>Writing instructions</strong>
            <span>Sign-off: {displayedSenderName || "Not set"}</span>
          </button>
          {campaign.state !== "completed" && !editingPrompt && (
            <button
              className="button secondary small-button"
              onClick={() => {
                setPromptDraft(displayedPrompt);
                setSenderNameDraft(displayedSenderName);
                setInstructionsOpen(true);
                setEditingPrompt(true);
                setError("");
              }}
              disabled={working || generating || sending}
            >
              <Pencil size={14} /> Edit prompt
            </button>
          )}
        </div>
        {(instructionsOpen || editingPrompt) && (
          <div id="campaign-instructions" className={styles.instructionsBody}>
            {!editingPrompt && (
              <p className={styles.campaignBrief}>{displayedPrompt}</p>
            )}
            {editingPrompt && (
              <div className={styles.campaignPromptEditor}>
                <label htmlFor="individual-campaign-prompt">
                  What should the notes say?
                </label>
                <textarea
                  id="individual-campaign-prompt"
                  value={promptDraft}
                  onChange={(event) => setPromptDraft(event.target.value)}
                  maxLength={2_000}
                  rows={7}
                />
                <label htmlFor="individual-campaign-sender-name">
                  Sign off as
                </label>
                <input
                  id="individual-campaign-sender-name"
                  value={senderNameDraft}
                  onChange={(event) => setSenderNameDraft(event.target.value)}
                  maxLength={120}
                  placeholder="Your name"
                />
                <p>
                  New drafts and regenerations use this prompt. The name is
                  added to unsent emails after the closing line, including
                  approved drafts.
                </p>
                <div className={styles.campaignPromptActions}>
                  <button
                    className="button primary small-button"
                    onClick={() => void savePrompt()}
                    disabled={
                      working ||
                      generating ||
                      sending ||
                      promptDraft.trim().length < 20 ||
                      (promptDraft.trim() === displayedPrompt &&
                        senderNameDraft.trim() === displayedSenderName)
                    }
                  >
                    {working ? "Saving…" : "Save prompt"}
                  </button>
                  <button
                    className="button secondary small-button"
                    onClick={() => setEditingPrompt(false)}
                    disabled={working}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}
      <dl className={styles.campaignProgress} aria-label="Campaign progress">
        <div>
          <dt>Contacts</dt>
          <dd>{deliveries.length}</dd>
        </div>
        <div>
          <dt>To generate</dt>
          <dd>{queued}</dd>
        </div>
        <div>
          <dt>To review</dt>
          <dd>{ready}</dd>
        </div>
        <div>
          <dt>Approved to send</dt>
          <dd>{approved}</dd>
        </div>
        <div>
          <dt>Sent</dt>
          <dd>{sentCount}</dd>
        </div>
        {failures > 0 && (
          <div>
            <dt>Generation errors</dt>
            <dd>{failures}</dd>
          </div>
        )}
      </dl>
      <div className={styles.campaignSettings}>
        <section
          className={styles.campaignContacts}
          aria-labelledby="campaign-contacts-heading"
        >
          <div>
            <h3 id="campaign-contacts-heading">Contacts</h3>
            <p>Add people to this campaign. Duplicate emails are ignored.</p>
          </div>
          <div className={styles.campaignContactActions}>
            <button
              type="button"
              className="button secondary small-button"
              disabled={working || sending || deliveries.length >= 500}
              onClick={() => setAddMode("manual")}
            >
              Add contact
            </button>
            <button
              type="button"
              className="button secondary small-button"
              disabled={working || sending || deliveries.length >= 500}
              onClick={() => setAddMode("csv")}
            >
              <Upload size={15} /> Import CSV
            </button>
          </div>
        </section>
        <section
          className={styles.campaignEmailSettings}
          aria-labelledby="campaign-email-heading"
        >
          <h3 id="campaign-email-heading">Email settings</h3>
          <div className={styles.campaignEmailFields}>
            <label className={styles.campaignSelect}>
              Email format
              <select
                aria-label="Email format"
                value={displayedFormat}
                disabled={working || sending || !canReview}
                onChange={(event) => {
                  const emailFormat = event.target
                    .value as MarketingEmailFormat;
                  if (demo) setDemoFormat(emailFormat);
                  else
                    void mutate(
                      {
                        action: "setEmailFormat",
                        campaignId: campaign.id,
                        emailFormat,
                      },
                      "Email format saved for unsent emails.",
                    );
                }}
              >
                <option value="branded">Branded email</option>
                <option value="text">Plain text (normal email)</option>
              </select>
            </label>
            <label className={styles.campaignSelect}>
              From
              <select
                aria-label="Marketing sender"
                value={effectiveSender}
                disabled={campaign.state === "completed" || working || sending}
                onChange={(event) => {
                  if (event.target.value === "connect-another") {
                    window.location.assign("/api/marketing/senders/connect");
                    return;
                  }
                  void mutate(
                    {
                      action: "setSender",
                      campaignId: campaign.id,
                      email: event.target.value,
                    },
                    `Sender set to ${event.target.value}.`,
                  );
                }}
              >
                {!effectiveSender && (
                  <option value="">Choose Gmail sender</option>
                )}
                {senders.map((item) => (
                  <option value={item.email} key={item.email}>
                    {item.email}
                    {item.kind === "company" ? " · company" : ""}
                  </option>
                ))}
                {canConnectSender && (
                  <option value="connect-another">
                    + Connect another Gmail
                  </option>
                )}
              </select>
            </label>
          </div>
          <p>
            Changes apply to unsent emails. Sent messages keep their original
            sender and format.
          </p>
          {!senderReady && (
            <p className={styles.caution}>
              Select a connected Gmail sender before sending.
            </p>
          )}
        </section>
      </div>
      <div className={styles.campaignReviewHeader}>
        <div>
          <h3>Review messages</h3>
          <p>
            {incomplete
              ? "Review and approve drafts, then preview your emails before sending."
              : "View your campaign messages and delivery history."}
          </p>
        </div>
        <div className={styles.campaignReviewActions}>
          {canReview && (
            <>
              <button
                className="button secondary small-button"
                onClick={() => void generate()}
                disabled={generating || working || !queued || !aiReady}
              >
                <Sparkles size={15} />{" "}
                {generating ? "Generating…" : "Generate drafts"}
              </button>
              <button
                className="button secondary small-button"
                onClick={() =>
                  void mutate(
                    { action: "approveAll", campaignId: campaign.id },
                    "All generated drafts approved.",
                  )
                }
                disabled={working || !ready}
              >
                <Check size={15} /> Approve all generated
              </button>
            </>
          )}
          <button
            className="button primary small-button"
            onClick={() => {
              if (pendingDeliveries[0])
                void showPreview("send", pendingDeliveries[0]);
            }}
            disabled={sending || working || !sendableCount || !senderReady}
          >
            <Send size={15} />{" "}
            {sending
              ? "Sending…"
              : sendableCount
                ? `Send ${sendableCount} approved email${sendableCount === 1 ? "" : "s"}`
                : "Send approved emails"}
          </button>
        </div>
      </div>
      <div className={styles.reviewLayout}>
        <div className={styles.reviewList}>
          {deliveries.map((delivery) => (
            <button
              key={delivery.id}
              className={
                selectedId === delivery.id ? styles.reviewSelected : ""
              }
              onClick={() => open(delivery)}
            >
              <span>
                <strong>
                  {fieldValue(delivery.fields, [
                    "companyname",
                    "company",
                    "businessname",
                  ]) || delivery.recipient_email}
                </strong>
                <small>{delivery.recipient_email}</small>
              </span>
              <em>{delivery.state.replaceAll("_", " ")}</em>
            </button>
          ))}
        </div>
        <div className={styles.reviewEditor}>
          {selected ? (
            <>
              <span className={styles.overline}>PERSONALIZED DRAFT</span>
              <h3>
                {fieldValue(selected.fields, [
                  "companyname",
                  "company",
                  "businessname",
                ]) || selected.recipient_email}
              </h3>
              <div className={styles.csvColumns}>
                {Object.entries(selected.fields)
                  .filter(([, value]) => value)
                  .map(([key, value]) => (
                    <span key={key}>
                      {key}: {value}
                    </span>
                  ))}
              </div>
              {selected.error && (
                <p className={styles.caution}>{selected.error}</p>
              )}
              <label>
                Subject
                <input
                  value={editSubject}
                  onChange={(event) => setEditSubject(event.target.value)}
                  maxLength={160}
                  disabled={!selectedEditable}
                />
              </label>
              <label>
                Message
                <textarea
                  value={editBody}
                  onChange={(event) => setEditBody(event.target.value)}
                  rows={11}
                  maxLength={4000}
                  disabled={!selectedEditable}
                />
              </label>
              <p className={styles.privacyNote}>
                {displayedSenderName
                  ? "Your sign-off is shown in the message and included in the preview and sent email."
                  : "Set a name in Edit prompt to sign these emails."}
              </p>
              {(editSubject.trim() || selected.subject) &&
                (editBody.trim() || selected.body) && (
                  <button
                    type="button"
                    className={styles.previewAction}
                    onClick={() =>
                      void showPreview(
                        "inspect",
                        selected,
                        selectedEditable
                          ? { subject: editSubject, body: editBody }
                          : undefined,
                      )
                    }
                  >
                    <Eye size={15} /> Preview email
                  </button>
                )}
              <div className={styles.reviewActions}>
                {selectedEditable && (
                  <>
                    <button
                      className="button primary"
                      onClick={() =>
                        void mutate(
                          {
                            action: "reviewIndividual",
                            campaignId: campaign.id,
                            deliveryId: selected.id,
                            subject: editSubject,
                            body: editBody,
                          },
                          "Draft approved.",
                        )
                      }
                      disabled={
                        working ||
                        editSubject.trim().length < 5 ||
                        editBody.trim().length < 30
                      }
                    >
                      Save and approve
                    </button>
                    {["ready", "pending", "generation_failed"].includes(
                      selected.state,
                    ) && (
                      <button
                        className="button secondary"
                        onClick={() => void regenerate(selected)}
                        disabled={
                          working || generating || sending || !aiReady || demo
                        }
                        title="Replaces this draft and requires approval again before sending"
                      >
                        <RefreshCw size={14} />{" "}
                        {regeneratingId === selected.id
                          ? "Regenerating…"
                          : "Regenerate draft"}
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    if (nextDelivery) open(nextDelivery);
                  }}
                  disabled={working || !nextDelivery}
                >
                  Next <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <div className={styles.reviewEmpty}>
              <FileSpreadsheet size={26} />
              <h3>Choose a company</h3>
              <p>
                Generated subjects and messages appear here for review and
                editing.
              </p>
            </div>
          )}
        </div>
      </div>
      {addMode && (
        <MarketingCampaignRecipients
          mode={addMode}
          existingEmails={deliveries.map((row) => row.recipient_email)}
          onClose={() => setAddMode(null)}
          onAdd={addRecipients}
        />
      )}
      {previewMode && (
        <div className={styles.emailPreviewOverlay} onClick={closePreview}>
          <section
            className={styles.emailPreviewDialog}
            role="dialog"
            aria-modal="true"
            aria-label="Email preview"
            onClick={(event) => event.stopPropagation()}
          >
            <header className={styles.emailPreviewHeader}>
              <div>
                <span className={styles.overline}>RECIPIENT VIEW</span>
                <h2>
                  {previewMode === "send"
                    ? `Review ${sendableCount} approved email${sendableCount === 1 ? "" : "s"}`
                    : "Email preview"}
                </h2>
                <p>
                  {previewMode === "send"
                    ? "Select a recipient to inspect the exact saved email before sending."
                    : "This shows your current editor text. Save and approve changes before sending."}
                </p>
              </div>
              <button
                type="button"
                className={styles.emailPreviewClose}
                onClick={closePreview}
                aria-label="Close email preview"
              >
                <X size={18} />
              </button>
            </header>
            <div
              className={`${styles.emailPreviewContent} ${previewMode === "send" && pendingDeliveries.length > 1 ? "" : styles.emailPreviewContentSingle}`}
            >
              {previewMode === "send" && pendingDeliveries.length > 1 && (
                <nav
                  className={styles.emailPreviewRecipients}
                  aria-label="Approved email recipients"
                >
                  {pendingDeliveries.map((delivery) => (
                    <button
                      type="button"
                      key={delivery.id}
                      className={
                        delivery.id === previewId
                          ? styles.emailPreviewRecipientActive
                          : ""
                      }
                      onClick={() => void showPreview("send", delivery)}
                    >
                      {delivery.recipient_email}
                    </button>
                  ))}
                </nav>
              )}
              <div className={styles.emailPreviewMain}>
                {previewBusy ? (
                  <p className={styles.emailPreviewState}>Loading preview…</p>
                ) : previewError ? (
                  <p className={styles.caution} role="alert">
                    {previewError}
                  </p>
                ) : preview ? (
                  <>
                    <dl className={styles.emailPreviewMeta}>
                      <div>
                        <dt>From</dt>
                        <dd>
                          {businessName} &lt;{preview.sender}&gt;
                        </dd>
                      </div>
                      <div>
                        <dt>To</dt>
                        <dd>{preview.recipient}</dd>
                      </div>
                      <div>
                        <dt>Subject</dt>
                        <dd>{preview.subject}</dd>
                      </div>
                    </dl>
                    <iframe
                      title="Rendered email body"
                      sandbox=""
                      srcDoc={emailPreviewHtml(preview.html)}
                      className={styles.emailPreviewFrame}
                    />
                  </>
                ) : null}
              </div>
            </div>
            <footer className={styles.emailPreviewFooter}>
              <span>
                {previewMode === "send"
                  ? "Only approved emails are included. No email sends until you confirm."
                  : "Links are disabled in this preview."}
              </span>
              <button
                type="button"
                className="button secondary"
                onClick={closePreview}
              >
                Close
              </button>
              {previewMode === "send" && (
                <button
                  type="button"
                  className="button primary"
                  disabled={
                    !preview || previewBusy || !!previewError || sending
                  }
                  onClick={() => {
                    closePreview();
                    onSend();
                  }}
                >
                  <Send size={15} /> Send {sendableCount} approved
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
