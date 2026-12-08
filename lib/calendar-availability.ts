import type { CalendarEntry } from "./calendar";

/** Company events remain visible; only a member's timed assignments mark them busy. */
export function calendarAvailability(entry: CalendarEntry, profileId: string) {
  const startTime = entry.task?.startTime || entry.lead?.quoteStartTime || "";
  const assignedUserId =
    entry.task?.assignedUserId || entry.lead?.assignedUserId;
  const busy = Boolean(
    profileId &&
    startTime &&
    assignedUserId === profileId &&
    !entry.completed &&
    (entry.task || entry.lead),
  );
  return busy ? "opaque" : "transparent";
}
