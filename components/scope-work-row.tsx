"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Contractor, ScopeItem } from "@/lib/types";
import { validCalendarDate } from "@/lib/calendar";

type WorkPatch = Partial<
  Pick<ScopeItem, "status" | "dueDate" | "contractorId">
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
    busy: boolean;
  }) => ReactNode;
}) {
  const [pending, setPending] = useState<WorkPatch>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const [failed, setFailed] = useState<WorkPatch | null>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const editable = Boolean(onSave);
  useEffect(() => {
    if (
      dateInput.current &&
      document.activeElement !== dateInput.current &&
      pending.dueDate === undefined
    )
      dateInput.current.value = item.dueDate || "";
  }, [item.dueDate, pending.dueDate]);
  useEffect(() => {
    if (!focusDate || !editable) return;
    dateInput.current?.focus({ preventScroll: true });
    dateInput.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [focusDate, editable]);

  async function save(patch: WorkPatch) {
    if (!onSave || saving.current) return;
    if (patch.dueDate && !validCalendarDate(patch.dueDate)) {
      setError("Enter a valid calendar date.");
      return;
    }
    if (
      Object.entries(patch).every(
        ([key, value]) => (item[key as keyof WorkPatch] || "") === value,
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
      return;
    }
    saving.current = true;
    if (patch.dueDate !== undefined && dateInput.current)
      dateInput.current.value = patch.dueDate;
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
  return children({
    busy,
    contractor: onSave ? (
      <select
        className="scope-work-control scope-work-contractor"
        aria-label={`Subcontractor for ${item.title}`}
        value={contractorId}
        disabled={locked}
        onChange={(event) => void save({ contractorId: event.target.value })}
      >
        <option value="">None</option>
        {contractorId &&
          !contractors.some((contractor) => contractor.id === contractorId) && (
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
    status: onSave ? (
      <select
        className="scope-work-control scope-work-status"
        aria-label={`Status for ${item.title}`}
        value={pending.status ?? item.status}
        disabled={locked}
        onChange={(event) =>
          void save({ status: event.target.value as ScopeItem["status"] })
        }
      >
        {["To do", "In progress", "Done"].map((status) => (
          <option key={status}>{status}</option>
        ))}
      </select>
    ) : null,
    date: onSave ? (
      <div className="scope-work-date-wrap">
        <input
          className="scope-work-control scope-work-date"
          type="date"
          aria-label={`Calendar date for ${item.title}`}
          ref={dateInput}
          defaultValue={item.dueDate || ""}
          disabled={locked}
          onBlur={(event) => {
            if (!event.currentTarget.validity.valid) {
              setFailed(null);
              setError("Enter a complete date, or use Clear date.");
              return;
            }
            void save({ dueDate: event.currentTarget.value });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        {(item.dueDate || pending.dueDate) && (
          <button
            type="button"
            className="text-button link scope-work-clear"
            disabled={locked}
            aria-label={`Clear date for ${item.title}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void save({ dueDate: "" })}
          >
            Clear date
          </button>
        )}
      </div>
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
                  if (dateInput.current)
                    dateInput.current.value = item.dueDate || "";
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
