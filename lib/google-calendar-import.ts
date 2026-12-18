import { z } from "zod";
import {
  calendarDate,
  calendarKey,
  validCalendarDate,
  type CalendarEntry,
} from "./calendar";
import { workTimeZone } from "./work";

const eventTime = z.object({
  date: z.string().optional(),
  dateTime: z.string().optional(),
  timeZone: z.string().optional(),
});
export const incomingGoogleEventSchema = z.object({
  id: z.string().min(1),
  etag: z.string().optional(),
  status: z.string().optional(),
  summary: z.string().optional(),
  location: z.string().optional(),
  htmlLink: z.string().optional(),
  description: z.string().optional(),
  transparency: z.string().optional(),
  start: eventTime.optional(),
  end: eventTime.optional(),
  recurrence: z.array(z.string()).optional(),
  attendees: z
    .array(
      z.object({
        self: z.boolean().optional(),
        responseStatus: z.string().optional(),
      }),
    )
    .optional(),
  extendedProperties: z
    .object({ private: z.record(z.string(), z.string()).optional() })
    .optional(),
});
export type IncomingGoogleEvent = z.infer<typeof incomingGoogleEventSchema>;
export interface CalendarSchedule {
  date: string;
  endDate: string;
  startTime: string;
  endTime: string;
}
export interface LinkedCalendarState {
  eventId: string;
  app: CalendarSchedule;
  google: CalendarSchedule;
  /** Missing on existing connections, which were exported using Eastern time. */
  timeZone?: string;
}
export interface ImportedCalendarEvent extends CalendarSchedule {
  id: string;
  title: string;
  location: string;
  url: string;
  calendar: "personal" | "company";
}
export const personalCalendarScope =
  "https://www.googleapis.com/auth/calendar.events.readonly";
export function canReadPersonalCalendar(scope = "") {
  return scope
    .split(/\s+/)
    .some((s) =>
      [
        personalCalendarScope,
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar.events",
        "https://www.googleapis.com/auth/calendar",
      ].includes(s),
    );
}
export function shiftCalendarDay(date: string, days: number) {
  const value = calendarDate(date);
  value.setDate(value.getDate() + days);
  return calendarKey(value);
}
function localTime(value: string, timeZone: string, zone?: string) {
  if (
    zone === timeZone &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value) &&
    validCalendarDate(value.slice(0, 10))
  )
    return { date: value.slice(0, 10), time: value.slice(11, 16) };
  // Google supplies offsets for event instants. Never interpret an unqualified time in the server timezone.
  if (
    !/(?:Z|[+-]\d\d:\d\d)$/i.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new Error("Google returned an invalid event time.");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}
export function googleEventSchedule(
  event: IncomingGoogleEvent,
  timeZone = workTimeZone,
): CalendarSchedule {
  if (event.status === "cancelled")
    return { date: "", endDate: "", startTime: "", endTime: "" };
  if (event.start?.date && event.end?.date) {
    if (
      !validCalendarDate(event.start.date) ||
      !validCalendarDate(event.end.date) ||
      event.end.date <= event.start.date
    )
      throw new Error("Google returned an invalid all-day date range.");
    return {
      date: event.start.date,
      endDate: shiftCalendarDay(event.end.date, -1),
      startTime: "",
      endTime: "",
    };
  }
  if (
    !event.start?.dateTime ||
    !event.end?.dateTime ||
    Date.parse(event.end.dateTime) <= Date.parse(event.start.dateTime)
  )
    throw new Error("Google returned an invalid event date range.");
  const start = localTime(event.start.dateTime, timeZone, event.start.timeZone),
    end = localTime(event.end.dateTime, timeZone, event.end.timeZone);
  return {
    date: start.date,
    endDate: end.time === "00:00" ? shiftCalendarDay(end.date, -1) : end.date,
    startTime: start.time,
    endTime: end.time,
  };
}
export function entrySchedule(entry: CalendarEntry): CalendarSchedule {
  return {
    date: entry.date,
    endDate: entry.endDate || entry.date,
    startTime: entry.task?.startTime || entry.lead?.quoteStartTime || "",
    endTime: entry.task?.endTime || entry.lead?.quoteEndTime || "",
  };
}
export function sameSchedule(a: CalendarSchedule, b: CalendarSchedule) {
  return (
    a.date === b.date &&
    a.endDate === b.endDate &&
    a.startTime === b.startTime &&
    a.endTime === b.endTime
  );
}
/** App edits win if both sides changed since the last successful export. */
export function shouldImportSchedule(
  entry: CalendarEntry,
  event: IncomingGoogleEvent,
  previous?: LinkedCalendarState,
  timeZone = workTimeZone,
) {
  return Boolean(
    previous &&
    // A settings change is not an edit made in Google. Re-export the app's
    // unchanged wall time in the new zone before accepting further edits.
    (previous.timeZone || workTimeZone) === timeZone &&
    sameSchedule(entrySchedule(entry), previous.app) &&
    !sameSchedule(googleEventSchedule(event, timeZone), previous.google),
  );
}
export function schedulePatch(
  entry: CalendarEntry,
  event: IncomingGoogleEvent,
  timeZone = workTimeZone,
): Record<string, string> {
  if (event.recurrence?.length)
    throw new Error(
      "Recurring project work must be scheduled in Service Buddy.",
    );
  const s = googleEventSchedule(event, timeZone);
  if (entry.task || entry.lead) {
    if (
      s.date &&
      (s.endDate !== s.date || (s.startTime && s.endTime <= s.startTime))
    )
      throw new Error(
        "Work and consultations must start and finish on the same day. Use scope work for a date range.",
      );
    return entry.task
      ? { dueDate: s.date, startTime: s.startTime, endTime: s.endTime }
      : {
          quoteDate: s.date,
          quoteStartTime: s.startTime,
          quoteEndTime: s.endTime,
        };
  }
  if (s.startTime)
    throw new Error(
      "Scope work and project milestones use all-day dates in Service Buddy.",
    );
  if (entry.scope)
    return { dueDate: s.date, endDate: s.endDate === s.date ? "" : s.endDate };
  if (s.date && s.endDate !== s.date)
    throw new Error("Project milestones must remain single-day events.");
  return entry.kind === "start" ? { startDate: s.date } : { endDate: s.date };
}
export function importedGoogleEvent(
  event: IncomingGoogleEvent,
  calendar: ImportedCalendarEvent["calendar"],
  timeZone = workTimeZone,
): ImportedCalendarEvent | null {
  if (
    event.status === "cancelled" ||
    event.attendees?.some((a) => a.self && a.responseStatus === "declined") ||
    event.extendedProperties?.private?.premiumRemodelEntryId
  )
    return null;
  const schedule = googleEventSchedule(event, timeZone);
  const url = event.htmlLink || "";
  return {
    ...schedule,
    id: `${calendar}:${event.id}`,
    title: (event.summary || "Google Calendar event").slice(0, 300),
    location: (event.location || "").slice(0, 1000),
    calendar,
    url: /^https:\/\/calendar\.google\.com\//.test(url)
      ? url
      : "https://calendar.google.com/calendar/u/0/r",
  };
}
export function importedCalendarEntries(
  events: ImportedCalendarEvent[],
): CalendarEntry[] {
  return events.map((event) => ({
    id: `google:${event.id}`,
    date: event.date,
    endDate: event.endDate,
    title: event.title,
    kind: "google",
    completed: false,
    google: event,
  }));
}

/** Full bounded replacement also removes cancellations and old recurrence instances. Publish only after every page succeeds. */
export async function pullGoogleCalendarEvents(
  calendarId: string,
  calendar: ImportedCalendarEvent["calendar"],
  request: (path: string) => Promise<unknown>,
  now = new Date(),
  timeZone = workTimeZone,
) {
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() - 90);
  const end = new Date(now);
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  const events = new Map<string, ImportedCalendarEvent>();
  let pageToken = "";
  const seenPages = new Set<string>();
  do {
    const params = new URLSearchParams({
      singleEvents: "true",
      showDeleted: "false",
      maxResults: "2500",
      timeMin: start.toISOString(),
      timeMax: end.toISOString(),
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = z
      .object({
        items: z.array(incomingGoogleEventSchema).default([]),
        nextPageToken: z.string().optional(),
      })
      .parse(
        await request(
          `/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
        ),
      );
    for (const raw of page.items) {
      const event = importedGoogleEvent(raw, calendar, timeZone);
      if (event) events.set(event.id, event);
    }
    pageToken = page.nextPageToken || "";
    if (events.size > 10000 || (pageToken && seenPages.has(pageToken)))
      throw new Error(
        "There are too many Google events to import. The previous calendar view has been kept.",
      );
    if (pageToken) seenPages.add(pageToken);
  } while (pageToken);
  return [...events.values()];
}
