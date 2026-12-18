// Runs in a separate react-server process. Every database/Google request is intercepted;
// no real credentials, Google accounts, or production records are used.
import assert from "node:assert/strict";
import { createCipheriv } from "node:crypto";
import { demoWorkspace } from "../../lib/demo";
import { calendarEntries } from "../../lib/calendar";
import { entrySchedule } from "../../lib/google-calendar-import";
import type { WorkspaceUser } from "../../lib/auth";

const org = "00000000-0000-4000-8000-000000000001";
const matt = "00000000-0000-4000-8000-000000000002";
const walker = "00000000-0000-4000-8000-000000000003";
const key = Buffer.alloc(32, 9),
  iv = Buffer.alloc(12, 8);
const cipher = createCipheriv("aes-256-gcm", key, iv);
cipher.setAAD(Buffer.from("premium-remodel:refresh-token:v1"));
const ciphertext = Buffer.concat([
  cipher.update("fixture-refresh-token"),
  cipher.final(),
]);
const sealed = [
  "v1",
  iv.toString("base64url"),
  cipher.getAuthTag().toString("base64url"),
  ciphertext.toString("base64url"),
].join(".");
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: "https://calendar-db.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key",
  SUPABASE_ORGANIZATION_ID: org,
  GOOGLE_CALENDAR_CLIENT_ID: "fixture-client",
  GOOGLE_CALENDAR_CLIENT_SECRET: "fixture-secret",
  GOOGLE_TOKEN_ENCRYPTION_KEY: key.toString("base64url"),
  APP_URL: "https://servicebuddy.test",
});
// Deliberately models heterogeneous PostgREST rows in the intercepted test database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const sample = demoWorkspace();
const project = { ...sample.projects[0], startDate: "", endDate: "" };
const task = {
  ...sample.tasks[0],
  projectId: project.id,
  dueDate: "2026-12-09",
  startTime: "09:00",
  endTime: "10:00",
  status: "To do" as const,
  updatedAt: "2026-12-09T00:00:00Z",
};
const workspace = {
  ...sample,
  projects: [project],
  tasks: [task],
  scope: [],
  leads: [],
};
const entry = calendarEntries(workspace).find((e) => e.task)!;
const user: WorkspaceUser = {
  id: matt,
  organizationId: org,
  name: "Matt",
  email: "matt@example.test",
  authUserId: matt,
  role: "admin",
  group: "owner",
};
const connection: Row = {
  profile_id: matt,
  organization_id: org,
  google_account_id: "matt-google",
  google_email: "matt@example.test",
  refresh_token_ciphertext: sealed,
  calendar_id: "company-matt",
  calendar_name: "Premium Remodel",
  connected_at: "2026-12-09T00:00:00Z",
  disconnected_at: null,
  last_synced_at: null,
  last_error: null,
  updated_at: "2026-12-09T00:00:00Z",
  personal_events_enabled: true,
  imported_events: [],
  schedule_state: {
    [entry.id]: {
      eventId: "remote-task",
      app: entrySchedule(entry),
      google: entrySchedule(entry),
    },
  },
  sync_lock_token: null,
  sync_lock_until: null,
};
const connections = [
  connection,
  {
    ...connection,
    profile_id: walker,
    google_email: "walker@example.test",
    imported_events: [],
  },
];
let configuredTimeZone = "America/New_York";
const records: Row[] = [
  {
    organization_id: org,
    id: project.id,
    kind: "project",
    data: structuredClone(project),
  },
  {
    organization_id: org,
    id: task.id,
    kind: "task",
    data: structuredClone(task),
    updated_at: task.updatedAt,
  },
];
let remote: Row = {
  id: "remote-task",
  etag: '"version-1"',
  summary: "Work",
  start: { dateTime: "2026-12-10T15:00:00Z" },
  end: { dateTime: "2026-12-10T16:00:00Z" },
  extendedProperties: {
    private: { premiumRemodelEntryId: entry.id, premiumRemodelOrg: org },
  },
};
const manual = {
  id: "company-manual",
  summary: "Supplier call",
  start: { date: "2026-12-11" },
  end: { date: "2026-12-12" },
};
const personal = {
  id: "personal-call",
  summary: "Private dentist appointment",
  start: { dateTime: "2026-12-12T15:00:00Z" },
  end: { dateTime: "2026-12-12T16:00:00Z" },
};
let failPrimary = false;
let primaryReads = 0;
const googleWrites: {
  path: string;
  method: string;
  data: Row;
  headers: Headers;
}[] = [];
function matches(row: Row, url: URL) {
  for (const [name, value] of url.searchParams) {
    if (["select", "order", "limit", "offset", "or"].includes(name)) continue;
    if (value.startsWith("eq.") && String(row[name]) !== value.slice(3))
      return false;
    if (value === "is.null" && row[name] != null) return false;
    if (value === "not.is.null" && row[name] == null) return false;
  }
  if (
    url.searchParams.has("or") &&
    row.sync_lock_until &&
    Date.parse(row.sync_lock_until) >= Date.now()
  )
    return false;
  return true;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init),
    url = new URL(req.url);
  if (url.hostname === "calendar-db.test") {
    const table = url.pathname.split("/").pop();
    const rows =
      table === "remodel_google_calendar_connections"
        ? connections
        : table === "remodel_records"
          ? records
          : table === "remodel_business_config"
            ? [
                {
                  organization_id: org,
                  regional: { timezone: configuredTimeZone },
                },
              ]
            : table === "organizations"
              ? [{ id: org, name: "Premium Remodel" }]
              : [];
    const selected = rows.filter((row) => matches(row, url));
    if (req.method === "PATCH") {
      const body = await req.json();
      for (const row of selected) Object.assign(row, body);
    } else if (req.method === "POST") {
      assert.equal(
        table,
        "remodel_audit_events",
        `Unexpected insert into ${table}`,
      );
      return json(null, 201);
    }
    return json(
      req.headers.get("accept")?.includes("vnd.pgrst.object")
        ? selected[0] || null
        : selected,
    );
  }
  if (url.hostname === "oauth2.googleapis.com")
    return json({ access_token: "fixture-access", token_type: "Bearer" });
  assert.equal(
    url.hostname,
    "www.googleapis.com",
    "Unexpected outbound request",
  );
  const path = url.pathname;
  if (req.method === "GET") {
    if (path.includes("/calendars/primary/")) {
      primaryReads++;
      return failPrimary
        ? json({ error: { message: "Temporary failure" } }, 503)
        : json({ items: [personal] });
    }
    return json({ items: [remote, manual] });
  }
  const data = req.method === "DELETE" ? {} : await req.json();
  googleWrites.push({ path, method: req.method, data, headers: req.headers });
  assert.ok(
    !path.includes("/primary/"),
    "Personal Google calendar must never be written",
  );
  assert.ok(
    !path.includes("company-manual"),
    "Manual Google event must never be overwritten or deleted",
  );
  if (req.method === "PUT")
    remote = { ...data, id: "remote-task", etag: '"version-2"' };
  return req.method === "DELETE"
    ? new Response(null, { status: 204 })
    : json(remote);
};

const { syncUserGoogleCalendar, privateGoogleCalendarEvents } =
  await import("../../lib/google-calendar");
const request = new Request("https://servicebuddy.test/api/google-calendar", {
  method: "POST",
});
await syncUserGoogleCalendar(request, user);
assert.equal(records[1].data.dueDate, "2026-12-10");
assert.equal(records[1].data.startTime, "10:00");
assert.equal(
  records[1].data.title,
  task.title,
  "Only schedule fields may change",
);
assert.equal(connection.sync_lock_token, null);
assert.equal(connection.last_error, null);
assert.equal(connection.imported_events.length, 2);
assert.equal(connection.schedule_state[entry.id].app.date, "2026-12-10");
assert.equal(googleWrites[0].headers.get("If-Match"), '"version-1"');
assert.deepEqual(
  (await privateGoogleCalendarEvents(user)).map((e) => e.title),
  ["Supplier call", "Private dentist appointment"],
);
assert.deepEqual(
  await privateGoogleCalendarEvents({ ...user, id: walker }),
  [],
  "Another administrator must not receive Matt's private events",
);
assert.deepEqual(
  await privateGoogleCalendarEvents({
    ...user,
    organizationId: "other-company",
  }),
  [],
);
assert.ok(!JSON.stringify(records).includes("Private dentist"));

// A provider failure preserves the entire last successful overlay, not a company-only partial result.
const beforeFailure = structuredClone(connection.imported_events);
failPrimary = true;
await syncUserGoogleCalendar(request, user);
assert.deepEqual(connection.imported_events, beforeFailure);
assert.ok(connection.last_error);
assert.equal(connection.sync_lock_token, null);
failPrimary = false;

// Changing company timezone re-exports the app's wall time; it must not
// misinterpret the old Google instant as an edit and move scheduled work.
configuredTimeZone = "America/Los_Angeles";
await syncUserGoogleCalendar(request, user);
assert.equal(records[1].data.startTime, "10:00");
assert.equal(remote.start.timeZone, "America/Los_Angeles");
assert.equal(remote.start.dateTime, "2026-12-10T10:00:00");
assert.equal(connection.schedule_state[entry.id].timeZone, configuredTimeZone);
assert.equal(
  connection.imported_events.find((event: Row) => event.calendar === "personal")
    .startTime,
  "07:00",
);
// After the zone transition, a real Google move imports in the saved timezone.
remote = {
  ...remote,
  start: { dateTime: "2026-12-10T20:00:00Z" },
  end: { dateTime: "2026-12-10T21:00:00Z" },
};
await syncUserGoogleCalendar(request, user);
assert.equal(records[1].data.startTime, "12:00");
assert.equal(records[1].data.endTime, "13:00");

// Google cancellation lacks extended properties: the saved event ID still links it correctly.
remote = { id: "remote-task", status: "cancelled" };
await syncUserGoogleCalendar(request, user);
assert.equal(records[1].data.dueDate, "");
assert.equal(records[1].data.startTime, "");
assert.equal(records.length, 2, "Cancellation must never delete company work");

// Old app-only grants still sync company events and never attempt to read primary.
connection.personal_events_enabled = false;
const priorReads = primaryReads;
await syncUserGoogleCalendar(request, user);
assert.equal(primaryReads, priorReads);
assert.deepEqual(
  connection.imported_events.map((event: Row) => event.title),
  ["Supplier call"],
);

// A concurrent worker holds the lease; no Google requests or shared record changes may occur.
connection.sync_lock_until = new Date(Date.now() + 60000).toISOString();
const priorWrites = googleWrites.length;
await syncUserGoogleCalendar(request, user);
assert.equal(googleWrites.length, priorWrites);
assert.equal(primaryReads, priorReads);
connection.sync_lock_until = null;

// Disconnect hides the cached overlay immediately, even if a prior cache existed.
connection.disconnected_at = new Date().toISOString();
assert.deepEqual(await privateGoogleCalendarEvents(user), []);
console.log(
  "Server sync, privacy, failed import preservation, conditional writes, cancellation and disconnect passed.",
);
