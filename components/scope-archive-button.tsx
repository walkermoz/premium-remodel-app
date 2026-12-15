"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import type { ScopeItem } from "@/lib/types";

export default function ScopeArchiveButton({
  item,
  disabled,
  onClick,
}: {
  item: Pick<ScopeItem, "title" | "archived">;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      disabled={disabled}
      aria-label={`${item.archived ? "Restore" : "Archive"} ${item.title}`}
      title={
        item.archived
          ? "Restore item to scope and totals"
          : "Archive item and exclude from totals"
      }
      onClick={onClick}
    >
      {item.archived ? (
        <ArchiveRestore size={14} aria-hidden="true" />
      ) : (
        <Archive size={14} aria-hidden="true" />
      )}
    </button>
  );
}
