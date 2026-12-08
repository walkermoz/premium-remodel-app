import { expect, test } from "@playwright/test";
import { calendarAvailability } from "../lib/calendar-availability";
import { calendarEntries } from "../lib/calendar";
import { demoWorkspace } from "../lib/demo";
import { preserveWorkSchedule } from "../lib/work";
import { schemas } from "../lib/schemas";

const matt = "7f5afd74-c957-4ff3-9d3f-ba1fea68fece";
const walker = "14259f05-a6bb-4b16-bdd3-0564b0ba17e4";

function fixture() {
  const workspace = demoWorkspace();
  workspace.tasks = [
    {
      ...workspace.tasks[0],
      dueDate: "2026-12-09",
      status: "To do",
      assignedUserId: matt,
      startTime: "10:00",
      endTime: "11:00",
    },
  ];
  workspace.leads = [
    {
      ...workspace.leads[0],
      quoteDate: "2026-12-09",
      assignedUserId: matt,
      quoteStartTime: "13:00",
      quoteEndTime: "14:00",
    },
  ];
  return workspace;
}

test("only the assigned staff member is busy for a timed task or consultation", () => {
  const entries = calendarEntries(fixture());
  for (const entry of entries.filter((item) => item.task || item.lead)) {
    expect(calendarAvailability(entry, matt)).toBe("opaque");
    expect(calendarAvailability(entry, walker)).toBe("transparent");
    expect(calendarAvailability(entry, "")).toBe("transparent");
  }
});

test("untimed work, milestones and unassigned appointments never block the day", () => {
  const workspace = fixture();
  workspace.tasks[0].startTime = "";
  workspace.tasks[0].endTime = "";
  workspace.leads[0].assignedUserId = "";
  for (const entry of calendarEntries(workspace))
    expect(calendarAvailability(entry, matt)).toBe("transparent");
  workspace.leads[0].assignedUserId = matt;
  workspace.leads[0].quoteStartTime = "";
  workspace.leads[0].quoteEndTime = "";
  const consultation = calendarEntries(workspace).find((entry) => entry.lead)!;
  expect(calendarAvailability(consultation, matt)).toBe("transparent");
});

test("reassignment releases the previous staff calendar and blocks the new one", () => {
  const workspace = fixture();
  workspace.tasks[0].assignedUserId = walker;
  const entry = calendarEntries(workspace).find((item) => item.task)!;
  expect(calendarAvailability(entry, matt)).toBe("transparent");
  expect(calendarAvailability(entry, walker)).toBe("opaque");
  entry.completed = true;
  expect(calendarAvailability(entry, walker)).toBe("transparent");
});

test("staff assignment survives older task clients and can be explicitly cleared", () => {
  const task = fixture().tasks[0];
  expect(preserveWorkSchedule({ title: "Updated" }, task).assignedUserId).toBe(
    matt,
  );
  expect(
    preserveWorkSchedule({ assignedUserId: "" }, task).assignedUserId,
  ).toBe("");
  expect(schemas.task.parse(task).assignedUserId).toBe(matt);
  expect(schemas.lead.parse(fixture().leads[0]).assignedUserId).toBe(matt);
  expect(
    schemas.task.safeParse({ ...task, assignedUserId: "Matthew" }).success,
  ).toBe(false);
});
