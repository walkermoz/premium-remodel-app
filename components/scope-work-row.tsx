"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Contractor, ScopeItem } from "@/lib/types";
import { validCalendarDate, calendarDate } from "@/lib/calendar";
import { createPortal } from "react-dom";
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  ChevronDown,
} from "lucide-react";
import { Badge, Modal } from "./ui";
import { useRegionalFormat } from "./regional-format-context";

type WorkPatch = Partial<
  Pick<
    ScopeItem,
    "status" | "dueDate" | "endDate" | "contractorId" | "archived"
  >
>;

export default function ScopeWorkRow({
  item,
  contractors,
  onSave,
  focusDate,
  children,
}: {
  item: ScopeItem;
  contractors: Contractor[];
  onSave?: (data: Record<string, unknown>, item: ScopeItem) => Promise<void>;
  focusDate?: boolean;
  children: (controls: {
    status: ReactNode;
    date: ReactNode;
    contractor: ReactNode;
    feedback: ReactNode;
    archive: ReactNode;
    busy: boolean;
  }) => ReactNode;
}) {
  const [pending, setPending] = useState<WorkPatch>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const [failed, setFailed] = useState<WorkPatch | null>(null);
  const dateButton = useRef<HTMLButtonElement>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const regional = useRegionalFormat();
  const editable = Boolean(onSave);
  useEffect(() => {
    if (!focusDate || !editable) return;
    dateButton.current?.focus({ preventScroll: true });
    dateButton.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [focusDate, editable]);

  function openDates() {
    setStartDate(item.dueDate || "");
    setEndDate(item.endDate || "");
    setDatesOpen(true);
  }
  function cancelDates() {
    if (saving.current) return;
    setDatesOpen(false);
    setPending({});
    setFailed(null);
    setError("");
  }

  async function save(patch: WorkPatch) {
    if (!onSave || saving.current) return;
    if (
      (patch.dueDate && !validCalendarDate(patch.dueDate)) ||
      (patch.endDate &&
        (!validCalendarDate(patch.endDate) ||
          !patch.dueDate ||
          patch.endDate < patch.dueDate))
    ) {
      setError("End date must be on or after a valid start date.");
      return false;
    }
    if (
      Object.entries(patch).every(
        ([key, value]) =>
          (key === "archived"
            ? Boolean(item.archived)
            : (item[key as keyof WorkPatch] ?? "")) === value,
      )
    ) {
      setPending((current) => {
        const next = { ...current };
        for (const key of Object.keys(patch) as (keyof WorkPatch)[])
          delete next[key];
        return next;
      });
      setFailed(null);
      setError("");
      return true;
    }
    saving.current = true;
    setBusy(true);
    setPending((current) => ({ ...current, ...patch }));
    setError("");
    try {
      await onSave({ ...item, ...patch }, item);
      setPending((current) => {
        const next = { ...current };
        for (const key of Object.keys(patch) as (keyof WorkPatch)[])
          delete next[key];
        return next;
      });
      setFailed(null);
      return true;
    } catch (cause) {
      setFailed(patch);
      setError(
        cause instanceof Error ? cause.message : "Could not save this change.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const contractorId = pending.contractorId ?? item.contractorId;
  const locked = busy || Boolean(error && failed);
  const status = pending.status ?? item.status;
  const formatDate = (value: string) =>
    regional.date(calendarDate(value), { month: "short", day: "numeric" });
  const dateLabel = item.dueDate
    ? `${formatDate(item.dueDate)}${item.endDate && item.endDate !== item.dueDate ? ` – ${formatDate(item.endDate)}` : ""}`
    : "Schedule dates";
  return children({
    busy,
    archive: onSave ? (
      <button
        type="button"
        className="icon-button"
        disabled={locked}
        aria-label={`${item.archived ? "Restore" : "Archive"} ${item.title}`}
        title={
          item.archived
            ? "Restore item to scope and totals"
            : "Archive item and exclude from totals"
        }
        onClick={() => void save({ archived: !item.archived })}
      >
        {item.archived ? (
          <ArchiveRestore size={14} aria-hidden="true" />
        ) : (
          <Archive size={14} aria-hidden="true" />
        )}
      </button>
    ) : null,
    contractor:
      onSave && !item.archived ? (
        <select
          className="scope-work-control scope-work-contractor"
          aria-label={`Subcontractor for ${item.title}`}
          value={contractorId}
          disabled={locked}
          onChange={(event) => void save({ contractorId: event.target.value })}
        >
          <option value="">None</option>
          {contractorId &&
            !contractors.some(
              (contractor) => contractor.id === contractorId,
            ) && (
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
      ) : null,
    status: item.archived ? (
      <span className="scope-archived-label">Archived</span>
    ) : onSave ? (
      <span className="scope-work-status-picker">
        <Badge status={status} />
        <ChevronDown size={12} aria-hidden="true" />
        <select
          aria-label={`Status for ${item.title}`}
          value={status}
          disabled={locked}
          onChange={(event) =>
            void save({ status: event.target.value as ScopeItem["status"] })
          }
        >
          {["To do", "In progress", "Done"].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </span>
    ) : null,
    date:
      onSave && !item.archived ? (
        <>
          <button
            type="button"
            className="scope-work-date-button"
            ref={dateButton}
            aria-label={`Schedule dates for ${item.title}`}
            aria-haspopup="dialog"
            disabled={locked}
            onClick={openDates}
          >
            <CalendarDays size={14} aria-hidden="true" />
            <span>{dateLabel}</span>
          </button>
          {datesOpen &&
            createPortal(
              <div className="scope-date-editor">
                <Modal
                  title="Schedule work"
                  subtitle={item.title}
                  onClose={cancelDates}
                >
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (await save({ dueDate: startDate, endDate }))
                        setDatesOpen(false);
                    }}
                  >
                    <div className="scope-date-fields">
                      <label>
                        Start date
                        <input
                          type="date"
                          aria-label={`Start date for ${item.title}`}
                          value={startDate}
                          disabled={busy}
                          required={Boolean(endDate)}
                          onChange={(event) => setStartDate(event.target.value)}
                        />
                      </label>
                      <label>
                        End date
                        <input
                          type="date"
                          aria-label={`End date for ${item.title}`}
                          value={endDate}
                          disabled={busy}
                          min={startDate || undefined}
                          onChange={(event) => setEndDate(event.target.value)}
                        />
                      </label>
                    </div>
                    <p className="muted">
                      Leave the end date blank for a single day.
                    </p>
                    {error && (
                      <p role="alert" className="scope-work-save-error">
                        Not saved: {error}
                      </p>
                    )}
                    <div className="scope-date-footer">
                      <button
                        type="button"
                        className="text-button link"
                        disabled={busy}
                        onClick={async () => {
                          if (await save({ dueDate: "", endDate: "" }))
                            setDatesOpen(false);
                        }}
                      >
                        Clear dates
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={busy}
                        onClick={cancelDates}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="button primary"
                        disabled={busy}
                      >
                        {busy ? "Saving…" : "Save dates"}
                      </button>
                    </div>
                  </form>
                </Modal>
              </div>,
              document.body,
            )}
        </>
      ) : null,
    feedback: (
      <>
        {busy && (
          <span className="scope-work-save-state" role="status">
            Saving…
          </span>
        )}
        {error && (
          <div className="scope-work-save-error" role="alert">
            <span>Not saved: {error}</span>
            <div>
              {failed && (
                <button
                  type="button"
                  className="text-button link"
                  disabled={busy}
                  onClick={() => void save(failed!)}
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                className="text-button link"
                disabled={busy}
                onClick={() => {
                  setPending({});
                  setFailed(null);
                  setError("");
                }}
              >
                Cancel change
              </button>
            </div>
          </div>
        )}
      </>
    ),
  });
}
