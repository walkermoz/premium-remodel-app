"use client";

import { useMemo, useState } from "react";
import { Modal } from "./ui";
import {
  parseMarketingCsv,
  suggestedEmailColumn,
  type MarketingCsv,
} from "@/lib/marketing-csv";
import {
  marketingCsvRecipients,
  marketingRecipientEmailSchema,
  uniqueMarketingRecipients,
  type MarketingRecipientRow,
} from "@/lib/marketing-recipients";
import styles from "./marketing-panel.module.css";
import { INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT } from "@/lib/marketing-limits";

export default function MarketingCampaignRecipients({
  mode,
  existingEmails,
  onClose,
  onAdd,
}: {
  mode: "manual" | "csv";
  existingEmails: string[];
  onClose: () => void;
  onAdd: (rows: MarketingRecipientRow[]) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  const [csv, setCsv] = useState<MarketingCsv | null>(null);
  const [emailColumn, setEmailColumn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = useMemo(
    () =>
      mode === "csv"
        ? csv && emailColumn
          ? marketingCsvRecipients(csv, emailColumn)
          : []
        : email.trim()
          ? [
              {
                email: email.trim(),
                fields: {
                  contact_name: name.trim(),
                  company_name: company.trim(),
                  notes: notes.trim(),
                },
              },
            ]
          : [],
    [mode, csv, emailColumn, email, name, company, notes],
  );
  const invalid = rows
    .map((row, index) => ({
      ...row,
      rowNumber: mode === "csv" ? csv?.rows[index]?.rowNumber : undefined,
    }))
    .filter(
      (row) => !marketingRecipientEmailSchema.safeParse(row.email).success,
    );
  const unique = uniqueMarketingRecipients(rows, existingEmails);
  const remaining = INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT - existingEmails.length;
  async function load(file?: File) {
    if (!file) return;
    setError("");
    setCsv(null);
    if (file.size > 1_000_000) {
      setError("Choose a CSV under 1 MB.");
      return;
    }
    try {
      const parsed = parseMarketingCsv(await file.text());
      setCsv(parsed);
      setEmailColumn(suggestedEmailColumn(parsed.headers));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read CSV.");
    }
  }
  async function submit() {
    if (busy || invalid.length || !unique.rows.length) return;
    setBusy(true);
    setError("");
    try {
      await onAdd(rows);
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not add contacts.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={mode === "manual" ? "Add contact" : "Import additional contacts"}
      subtitle={`${remaining} spaces available in this campaign. Duplicate email addresses are ignored.`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className={styles.recipientForm}>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {mode === "manual" ? (
          <div className={styles.individualFields}>
            <label>
              Email
              <input
                type="email"
                value={email}
                maxLength={320}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Contact name
              <input
                value={name}
                maxLength={500}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Company
              <input
                value={company}
                maxLength={500}
                onChange={(e) => setCompany(e.target.value)}
              />
            </label>
            <label>
              Notes
              <textarea
                value={notes}
                maxLength={500}
                rows={3}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </div>
        ) : (
          <div className={styles.individualFields}>
            <label>
              Additional CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void load(e.target.files?.[0])}
              />
            </label>
            {csv && (
              <label>
                Recipient email column
                <select
                  value={emailColumn}
                  onChange={(e) => setEmailColumn(e.target.value)}
                >
                  <option value="">Choose a column</option>
                  {csv.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {rows.length > 0 && (
          <p role="status">
            {unique.rows.length} new contacts. {unique.duplicates} duplicates
            ignored.
            {invalid.length > 0 &&
              ` ${invalid.length} invalid emails; fix these before importing.`}
          </p>
        )}
        {invalid.length > 0 && (
          <p className={styles.caution}>
            Check{" "}
            {invalid
              .slice(0, 3)
              .map((row) =>
                row.rowNumber
                  ? `row ${row.rowNumber}`
                  : row.email || "the email",
              )
              .join(", ")}
            {invalid.length > 3 ? ` and ${invalid.length - 3} more` : ""}.
          </p>
        )}
        {unique.rows.length > remaining && (
          <p className={styles.caution}>
            This campaign has room for {remaining} more contacts. Reduce the
            import size.
          </p>
        )}
        <p className={styles.privacyNote}>
          New contacts start as unapproved drafts. Addresses that unsubscribed
          are not added.
        </p>
        <div className={styles.reviewActions}>
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void submit()}
            disabled={
              busy ||
              !!invalid.length ||
              !unique.rows.length ||
              unique.rows.length > remaining
            }
          >
            {busy
              ? "Adding…"
              : mode === "manual"
                ? "Add contact"
                : "Import contacts"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
