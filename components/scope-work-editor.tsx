"use client";

import { useEffect, useRef, useState } from "react";
import type { Contractor, ScopeItem, TaskStatus } from "@/lib/types";
import { Modal } from "./ui";

export type ScopeWorkField = "status" | "dueDate" | "contractorId";

export default function ScopeWorkEditor({
  item,
  contractors,
  focus = "status",
  onSave,
  onClose,
}: {
  item: ScopeItem;
  contractors: Contractor[];
  focus?: ScopeWorkField;
  onSave: (data: Record<string, unknown>, item: ScopeItem) => Promise<void>;
  onClose: () => void;
}) {
  const [status, setStatus] = useState(item.status);
  const [dueDate, setDueDate] = useState(item.dueDate || "");
  const [contractorId, setContractorId] = useState(item.contractorId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>(`[name="${focus}"]`)?.focus();
  }, [focus]);
  return (
    <Modal
      title="Manage scope item"
      subtitle={item.title}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="form-fields"
        ref={form}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            await onSave({ ...item, status, dueDate, contractorId }, item);
            onClose();
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not update this item. Your changes have not been saved.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Status
          <select
            name="status"
            value={status}
            disabled={busy}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
          >
            {["To do", "In progress", "Done"].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Calendar date
          <input
            type="date"
            name="dueDate"
            value={dueDate}
            disabled={busy}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </label>
        <p className="muted">
          A date adds this scope item to the project and workspace calendars.
          Clear it to remove the scheduled date.
        </p>
        {dueDate && (
          <button
            type="button"
            className="text-button link"
            disabled={busy}
            onClick={() => setDueDate("")}
          >
            Clear date
          </button>
        )}
        <label>
          Subcontractor
          <select
            name="contractorId"
            value={contractorId}
            disabled={busy}
            onChange={(e) => setContractorId(e.target.value)}
          >
            <option value="">None</option>
            {contractorId &&
              !contractors.some((c) => c.id === contractorId) && (
                <option value={contractorId}>
                  Current subcontractor unavailable
                </option>
              )}
            {contractors.map((contractor) => (
              <option key={contractor.id} value={contractor.id}>
                {contractor.name}
                {contractor.company ? ` · ${contractor.company}` : ""}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          Changing the assignment keeps the item’s saved pricing and costs.
        </p>
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="scope-work-form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
