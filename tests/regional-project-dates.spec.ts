import { expect, test } from "@playwright/test";
import { demoWorkspace } from "../lib/demo";
import { projectDates } from "../lib/project-timing";
import { schemasForDate } from "../lib/schemas";
import { workToday } from "../lib/work";

test("project lifecycle dates and completion validation use the same organization-local day", () => {
  const now = new Date("2026-12-19T03:30:00Z");
  const original = {
    ...demoWorkspace().projects[0],
    startDate: "",
    endDate: "",
    status: "Planning" as const,
  };
  for (const [timeZone, expected] of [
    ["America/Los_Angeles", "2026-12-18"],
    ["Asia/Tokyo", "2026-12-19"],
  ]) {
    const today = workToday(now, timeZone);
    expect(today).toBe(expected);
    const schema = schemasForDate(today).project;
    const started = projectDates(
      { ...original, status: "In progress" },
      original,
      today,
    );
    expect(started.startDate).toBe(expected);
    expect(schema.safeParse(started).success).toBe(true);
    const finished = projectDates(
      { ...started, status: "Completed" },
      undefined,
      today,
    );
    expect(finished.completedDate).toBe(expected);
    expect(schema.safeParse(finished).success).toBe(true);
  }
});

test("future completion checks stay isolated between companies across midnight", () => {
  const now = new Date("2026-12-19T03:30:00Z");
  const completed = {
    ...demoWorkspace().projects[0],
    startDate: "2026-12-01",
    endDate: "",
    status: "Completed",
    completedDate: "2026-12-19",
  };
  const westCoast = schemasForDate(
    workToday(now, "America/Los_Angeles"),
  ).project;
  const tokyo = schemasForDate(workToday(now, "Asia/Tokyo")).project;
  expect(tokyo.safeParse(completed).success).toBe(true);
  const future = westCoast.safeParse(completed);
  expect(future.success).toBe(false);
  if (!future.success)
    expect(future.error.issues[0].message).toBe(
      "Completion date cannot be in the future",
    );
  expect(
    westCoast.safeParse({ ...completed, completedDate: "2026-12-18" }).success,
  ).toBe(true);
  expect(
    tokyo.safeParse({ ...completed, completedDate: "2026-12-20" }).success,
  ).toBe(false);
  // Constructing another organization's schema must not alter the first one.
  expect(westCoast.safeParse(completed).success).toBe(false);
});

test("organization-local saves preserve an existing completion date for older clients", () => {
  const current = {
    ...demoWorkspace().projects[0],
    startDate: "2026-12-01",
    endDate: "",
    status: "Completed" as const,
    completedDate: "2026-12-18",
  };
  const oldBrowser = { ...current, completedDate: undefined } as Record<
    string,
    unknown
  >;
  delete oldBrowser.completedDate;
  const today = workToday(new Date("2026-12-19T03:30:00Z"), "Asia/Tokyo");
  const preserved = projectDates(oldBrowser, current, today);
  expect(preserved.completedDate).toBe("2026-12-18");
  expect(schemasForDate(today).project.safeParse(preserved).success).toBe(true);
});
