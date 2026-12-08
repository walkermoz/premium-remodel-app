"use client";

import { useEffect, useState } from "react";
import type { User } from "@/lib/types";

export default function StaffAssignmentSelect({
  defaultValue = "",
  demo = false,
}: {
  defaultValue?: string;
  demo?: boolean;
}) {
  const [members, setMembers] = useState<User[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (demo) return;
    let active = true;
    fetch("/api/auth")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.members)) throw new Error();
        if (active) setMembers(data.members);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [demo]);
  return (
    <label>
      Assigned staff member
      <select name="assignedUserId" defaultValue={defaultValue}>
        <option value="">Unassigned</option>
        {defaultValue &&
          !members.some((member) => member.id === defaultValue) && (
            <option value={defaultValue}>Current staff assignment</option>
          )}
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name || member.email}
          </option>
        ))}
      </select>
      <small className="muted">
        {error
          ? "Could not load the team. Reopen this form to try again."
          : "Only timed work assigned to this person blocks their connected calendar. No time means no calendar block."}
      </small>
    </label>
  );
}
