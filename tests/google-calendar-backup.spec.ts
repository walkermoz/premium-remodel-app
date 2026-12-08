import { expect, test } from "@playwright/test";
import { runCalendarBackupBatch } from "../lib/google-calendar-backup";
import { calendarBackupAuthorized } from "../lib/google-calendar-backup-auth";
import { createHmac } from "node:crypto";

test("calendar worker accepts only recent signatures from its private scheduler", () => {
  const secret = "private-worker-test-key";
  const timestamp = "1796763600";
  const signature = createHmac("sha256", secret)
    .update(`calendar-backup:${timestamp}`)
    .digest("hex");
  const authorization = `Bearer ${timestamp}.${signature}`;
  const now = Number(timestamp) * 1000;
  expect(calendarBackupAuthorized(authorization, secret, now)).toBe(true);
  expect(calendarBackupAuthorized(authorization, "wrong-key", now)).toBe(false);
  expect(calendarBackupAuthorized(authorization, secret, now + 91000)).toBe(
    false,
  );
  expect(calendarBackupAuthorized(authorization, secret, now - 91000)).toBe(
    false,
  );
  expect(calendarBackupAuthorized(`Bearer ${secret}`, secret, now)).toBe(false);
  expect(calendarBackupAuthorized(null, secret, now)).toBe(false);
});

test("calendar backup isolates organizations and continues after a failed connection", async () => {
  const calls: [string, string[]][] = [];
  const result = await runCalendarBackupBatch(
    [
      { organization_id: "business-a", profile_id: "member-a" },
      { organization_id: "business-a", profile_id: "member-a" },
      { organization_id: "business-b", profile_id: "member-b" },
      { organization_id: "business-b", profile_id: "member-c" },
    ],
    async (organizationId, profiles) => {
      calls.push([organizationId, profiles]);
      if (organizationId === "business-a")
        throw new Error("Provider unavailable");
      return { synced: 1, failed: 1, skipped: 0 };
    },
  );
  expect(calls).toEqual([
    ["business-a", ["member-a"]],
    ["business-b", ["member-b", "member-c"]],
  ]);
  expect(result).toEqual({ processed: 3, synced: 1, failed: 2, skipped: 0 });
});

test("calendar backup does not create work for an empty connection list", async () => {
  let calls = 0;
  expect(
    await runCalendarBackupBatch([], async () => {
      calls++;
      return { synced: 0, failed: 0, skipped: 0 };
    }),
  ).toEqual({ processed: 0, synced: 0, failed: 0, skipped: 0 });
  expect(calls).toBe(0);
});

test("calendar backup endpoint rejects anonymous and invalid credentials", async ({
  request,
}) => {
  for (const authorization of ["", "Bearer wrong-calendar-worker-secret"]) {
    const response = await request.post("/api/google-calendar/worker", {
      headers: { Authorization: authorization },
    });
    expect(response.status()).toBe(401);
  }
});
