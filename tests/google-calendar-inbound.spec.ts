import { test, expect } from "@playwright/test";
import {
  canReadPersonalCalendar,
  googleEventSchedule,
  entrySchedule,
  shouldImportSchedule,
  schedulePatch,
  importedGoogleEvent,
  importedCalendarEntries,
  pullGoogleCalendarEvents,
  type IncomingGoogleEvent,
  type LinkedCalendarState,
} from "../lib/google-calendar-import";
import { calendarEntries } from "../lib/calendar";
import { demoWorkspace } from "../lib/demo";
import { entryTiming, groupUpcoming } from "../lib/work";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { sanitizeOrganizationExportValue } from "../lib/organization-export-sanitizer";

const timed = (id = "event-1"): IncomingGoogleEvent => ({
  id,
  summary: "Phone call",
  start: { dateTime: "2026-12-10T15:00:00Z" },
  end: { dateTime: "2026-12-10T15:15:00Z" },
});

test("organization exports exclude staff-private Google appointments and sync state", () => {
  expect(
    sanitizeOrganizationExportValue({
      connections: [
        {
          profile_id: "matt",
          calendar_name: "Premium Remodel",
          imported_events: [{ title: "Private appointment" }],
          schedule_state: { record: "private metadata" },
          sync_lock_token: "lease",
          sync_lock_until: "date",
          refresh_token_ciphertext: "secret",
        },
      ],
    }),
  ).toEqual({
    connections: [{ profile_id: "matt", calendar_name: "Premium Remodel" }],
  });
});
function linked() {
  const workspace = demoWorkspace();
  const task = workspace.tasks[0];
  Object.assign(task, {
    dueDate: "2026-12-09",
    startTime: "09:00",
    endTime: "10:00",
    status: "To do",
  });
  const entry = calendarEntries(workspace).find((e) => e.task?.id === task.id)!;
  const previous: LinkedCalendarState = {
    eventId: "event-1",
    app: entrySchedule(entry),
    google: entrySchedule(entry),
  };
  return { entry, previous };
}

test("Google scope upgrade is explicit; the old app-only scope cannot import personal appointments", () => {
  expect(
    canReadPersonalCalendar(
      "https://www.googleapis.com/auth/calendar.app.created",
    ),
  ).toBe(false);
  expect(canReadPersonalCalendar()).toBe(false);
  expect(
    canReadPersonalCalendar(
      "openid email https://www.googleapis.com/auth/calendar.events.readonly",
    ),
  ).toBe(true);
});
test("Google instants are converted to Eastern time across DST and midnight", () => {
  expect(googleEventSchedule(timed())).toEqual({
    date: "2026-12-10",
    endDate: "2026-12-10",
    startTime: "10:00",
    endTime: "10:15",
  });
  expect(
    googleEventSchedule({
      ...timed(),
      start: { dateTime: "2026-07-10T01:00:00Z" },
      end: { dateTime: "2026-07-10T02:00:00Z" },
    }),
  ).toEqual({
    date: "2026-07-09",
    endDate: "2026-07-09",
    startTime: "21:00",
    endTime: "22:00",
  });
  expect(() =>
    googleEventSchedule({ ...timed(), start: { dateTime: "not-a-date" } }),
  ).toThrow();
});
test("organization timezone controls imports, including DST and date boundaries", async () => {
  const event = {
    ...timed(),
    start: { dateTime: "2026-07-10T01:00:00Z" },
    end: { dateTime: "2026-07-10T02:00:00Z" },
  };
  expect(googleEventSchedule(event, "America/Los_Angeles")).toEqual({
    date: "2026-07-09",
    endDate: "2026-07-09",
    startTime: "18:00",
    endTime: "19:00",
  });
  expect(googleEventSchedule(event, "Asia/Tokyo")).toEqual({
    date: "2026-07-10",
    endDate: "2026-07-10",
    startTime: "10:00",
    endTime: "11:00",
  });
  expect(googleEventSchedule(timed(), "America/Los_Angeles").startTime).toBe(
    "07:00",
  );
  const imported = await pullGoogleCalendarEvents(
    "primary",
    "personal",
    async () => ({ items: [event] }),
    new Date("2026-07-01T00:00:00Z"),
    "Asia/Tokyo",
  );
  expect(imported[0].startTime).toBe("10:00");
  expect(imported[0].calendar).toBe("personal");
});
test("a settings timezone change cannot move work as though Google was edited", () => {
  const { entry, previous } = linked();
  expect(
    shouldImportSchedule(entry, timed(), previous, "America/Los_Angeles"),
  ).toBe(false);
  expect(schedulePatch(entry, timed(), "America/Los_Angeles")).toMatchObject({
    startTime: "07:00",
    endTime: "07:15",
  });
  expect(
    shouldImportSchedule(
      entry,
      timed(),
      { ...previous, timeZone: "America/Los_Angeles" },
      "America/Los_Angeles",
    ),
  ).toBe(true);
});
test("Google exclusive all-day ends become inclusive work dates without DST shifts", () => {
  const event = {
    id: "all-day",
    start: { date: "2026-03-07" },
    end: { date: "2026-03-10" },
  };
  expect(googleEventSchedule(event)).toEqual({
    date: "2026-03-07",
    endDate: "2026-03-09",
    startTime: "",
    endTime: "",
  });
  const { entry } = linked();
  expect(() => schedulePatch(entry, event)).toThrow(/same day/);
  const scope = {
    ...linked().entry,
    task: undefined,
    scope: demoWorkspace().scope[0],
  };
  expect(schedulePatch(scope, event)).toEqual({
    dueDate: "2026-03-07",
    endDate: "2026-03-09",
  });
});
test("linked Google edits update dates while app edits and first-sync data win conflicts", () => {
  const { entry, previous } = linked();
  expect(shouldImportSchedule(entry, timed(), previous)).toBe(true);
  expect(schedulePatch(entry, timed())).toEqual({
    dueDate: "2026-12-10",
    startTime: "10:00",
    endTime: "10:15",
  });
  expect(shouldImportSchedule(entry, timed())).toBe(false);
  entry.task!.dueDate = entry.date = "2026-12-11";
  expect(shouldImportSchedule(entry, timed(), previous)).toBe(false);
});
test("deleting a linked Google event clears its schedule, never deletes the task", () => {
  const { entry, previous } = linked();
  const cancelled = { id: previous.eventId, status: "cancelled" };
  expect(shouldImportSchedule(entry, cancelled, previous)).toBe(true);
  expect(schedulePatch(entry, cancelled)).toEqual({
    dueDate: "",
    startTime: "",
    endTime: "",
  });
  expect(entry.task!.title).toBeTruthy();
});
test("unsupported recurring or overnight linked work is flagged rather than silently changed", () => {
  const { entry } = linked();
  expect(() =>
    schedulePatch(entry, { ...timed(), recurrence: ["RRULE:FREQ=DAILY"] }),
  ).toThrow(/Recurring/);
  expect(() =>
    schedulePatch(entry, {
      ...timed(),
      end: { dateTime: "2026-12-11T15:00:00Z" },
    }),
  ).toThrow(/same day/);
});
test("private Google overlays omit declined/cancelled events and app-managed copies", () => {
  expect(
    importedGoogleEvent({ ...timed(), status: "cancelled" }, "personal"),
  ).toBeNull();
  expect(
    importedGoogleEvent(
      { ...timed(), attendees: [{ self: true, responseStatus: "declined" }] },
      "personal",
    ),
  ).toBeNull();
  expect(
    importedGoogleEvent(
      {
        ...timed(),
        extendedProperties: { private: { premiumRemodelEntryId: "task:abc" } },
      },
      "company",
    ),
  ).toBeNull();
  const event = importedGoogleEvent(
    { ...timed(), htmlLink: "javascript:alert(1)" },
    "personal",
  )!;
  expect(event.url).toBe("https://calendar.google.com/calendar/u/0/r");
  const entries = importedCalendarEntries([event]);
  expect(entryTiming(entries[0])).toBe("10:00 AM–10:15 AM");
  expect(entries[0].task).toBeUndefined();
  expect(groupUpcoming(entries, "2026-12-11")).toEqual([]);
});
test("Google import expands recurring instances, reads every page and deduplicates event IDs", async () => {
  const paths: string[] = [];
  const events = await pullGoogleCalendarEvents(
    "primary",
    "personal",
    async (path) => {
      paths.push(path);
      return paths.length === 1
        ? { items: [timed("instance-1")], nextPageToken: "next-page" }
        : { items: [timed("instance-1"), timed("instance-2")] };
    },
    new Date("2026-12-09T12:00:00Z"),
  );
  expect(events.map((e) => e.id)).toEqual([
    "personal:instance-1",
    "personal:instance-2",
  ]);
  expect(paths).toHaveLength(2);
  const first = new URL(paths[0], "https://calendar.test");
  expect(first.pathname).toBe("/calendars/primary/events");
  expect(first.searchParams.get("singleEvents")).toBe("true");
  expect(first.searchParams.get("timeMax")).toBe("2027-12-09T12:00:00.000Z");
  expect(paths[1]).toContain("pageToken=next-page");
});
test("a failed Google page never returns a partial replacement; a successful empty result clears cancellations", async () => {
  let count = 0;
  await expect(
    pullGoogleCalendarEvents("company-id", "company", async () => {
      if (++count === 1)
        return { items: [timed()], nextPageToken: "next-page" };
      throw new Error("Provider temporarily unavailable");
    }),
  ).rejects.toThrow(/unavailable/);
  expect(
    await pullGoogleCalendarEvents("primary", "personal", async () => ({
      items: [],
    })),
  ).toEqual([]);
});
test("private Google calendar API requires a staff login, even with a forged profile selector", async ({
  request,
}) => {
  const result = await request.get(
    "/api/google-calendar/events?profileId=someone-else&organizationId=other-business",
  );
  expect(result.status()).toBe(401);
});

test("server sync preserves private ownership and reconciles linked edits and cancellations", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--conditions=react-server",
      "--import=tsx",
      path.resolve("tests/fixtures/google-calendar-sync-runner.ts"),
    ],
    { cwd: process.cwd(), timeout: 30000 },
  );
  expect(stdout).toContain("Server sync, privacy");
});

test("imported Google events fit the mobile calendar and have no company task completion control", async ({
  page,
}) => {
  // Render outside Playwright's JSX transform, which replaces elements with test descriptors in CI.
  const { stdout: html } = await promisify(execFile)(
    process.execPath,
    ["--import=tsx", path.resolve("tests/fixtures/calendar-render.ts")],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        TSX_TSCONFIG_PATH: path.resolve(
          "tests/fixtures/calendar-render-tsconfig.json",
        ),
      },
    },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(
    `<meta name="viewport" content="width=device-width, initial-scale=1">${html}`,
  );
  await page.addStyleTag({
    content: await readFile(path.resolve("app/globals.css"), "utf-8"),
  });
  const agenda = page.getByRole("region", { name: "Selected day schedule" });
  await expect(
    agenda.getByRole("button", { name: "Phone call", exact: true }),
  ).toBeVisible();
  await expect(agenda).toContainText("Only you · Google Calendar");
  await expect(agenda).toContainText("10:00 AM–10:15 AM");
  await expect(
    page.getByRole("button", { name: "Complete Phone call" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
