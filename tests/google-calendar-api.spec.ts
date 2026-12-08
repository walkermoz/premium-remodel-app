import { expect, test } from "@playwright/test";
import {
  calendarApiFailure,
  googleCalendarRequest,
} from "../lib/google-calendar-api";

function failure(reason: string, message = reason) {
  return { error: { message, errors: [{ reason }] } };
}

test("calendar rate limits and platform failures do not ask for unnecessary reauthorization", () => {
  for (const reason of ["rateLimitExceeded", "userRateLimitExceeded"]) {
    const result = calendarApiFailure(403, failure(reason));
    expect(result.retryable).toBe(true);
    expect(result.message).not.toMatch(/reconnect/i);
  }
  expect(
    calendarApiFailure(403, failure("accessNotConfigured")).message,
  ).toContain("API needs to be enabled");
  expect(
    calendarApiFailure(
      403,
      failure("forbidden", "The calendar is not accessible"),
    ).message,
  ).toContain("The calendar is not accessible");
  expect(calendarApiFailure(403, failure("forbidden")).message).not.toMatch(
    /reconnect/i,
  );
  expect(calendarApiFailure(401, null).message).toContain(
    "Reconnect Google Calendar",
  );
  expect(
    calendarApiFailure(403, {
      error: { details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] },
    }).message,
  ).toContain("Reconnect Google Calendar");
});

test("calendar listing retries a temporary 403 without losing its Google connection", async () => {
  let calls = 0;
  const delays: number[] = [];
  const result = await googleCalendarRequest(
    "fake-test-token",
    "/calendars/app-created/events",
    {},
    async () => {
      calls++;
      return calls === 1
        ? Response.json(failure("userRateLimitExceeded"), { status: 403 })
        : Response.json({ items: [] });
    },
    async (ms) => {
      delays.push(ms);
    },
  );
  expect(result).toEqual({ items: [] });
  expect(calls).toBe(2);
  expect(delays).toEqual([250]);
});

test("calendar retries are bounded and cannot duplicate newly created calendars", async () => {
  let calls = 0;
  const limited = async () => {
    calls++;
    return Response.json(failure("rateLimitExceeded"), { status: 403 });
  };
  await expect(
    googleCalendarRequest(
      "fake-test-token",
      "/calendars/app-created/events",
      {},
      limited,
      async () => {},
    ),
  ).rejects.toThrow("rate-limited");
  expect(calls).toBe(3);
  calls = 0;
  await expect(
    googleCalendarRequest(
      "fake-test-token",
      "/calendars",
      { method: "POST", body: JSON.stringify({ summary: "Company" }) },
      limited,
      async () => {},
    ),
  ).rejects.toThrow("rate-limited");
  expect(calls).toBe(1);
});

test("event inserts with stable IDs can retry without generating duplicate events", async () => {
  let calls = 0;
  const ids: string[] = [];
  await googleCalendarRequest(
    "fake-test-token",
    "/calendars/app-created/events",
    { method: "POST", body: JSON.stringify({ id: "fixed-event-id" }) },
    async (_url, init) => {
      calls++;
      ids.push(JSON.parse(init!.body as string).id);
      return calls === 1
        ? Response.json(failure("backendError"), { status: 503 })
        : Response.json({ id: "fixed-event-id" });
    },
    async () => {},
  );
  expect(ids).toEqual(["fixed-event-id", "fixed-event-id"]);
});
