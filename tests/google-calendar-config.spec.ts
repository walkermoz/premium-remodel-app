import { test, expect } from "@playwright/test";
import {
  googleCalendarCredentials,
  googleCalendarBrowserOrigin,
} from "../lib/google-calendar-config";

test("calendar reuses the existing Google email client without mixing credentials", () => {
  const gmail = {
    GOOGLE_GMAIL_CLIENT_ID: "mail-id",
    GOOGLE_GMAIL_CLIENT_SECRET: "mail-secret",
  };
  expect(googleCalendarCredentials(gmail)).toEqual({
    clientId: "mail-id",
    clientSecret: "mail-secret",
  });
  expect(
    googleCalendarCredentials({
      ...gmail,
      GOOGLE_CALENDAR_CLIENT_ID: " calendar-id ",
      GOOGLE_CALENDAR_CLIENT_SECRET: " calendar-secret ",
    }),
  ).toEqual({ clientId: "calendar-id", clientSecret: "calendar-secret" });
  expect(
    googleCalendarCredentials({
      ...gmail,
      GOOGLE_CALENDAR_CLIENT_ID: "calendar-id",
    }),
  ).toEqual({ clientId: "calendar-id", clientSecret: "" });
  expect(googleCalendarCredentials({})).toEqual({
    clientId: "",
    clientSecret: "",
  });
});

test("calendar OAuth keeps trusted custom-domain sessions and rejects unrelated hosts", () => {
  const canonical = "https://servicebuddy-ui.vercel.app";
  const dashboard = "https://dashboard.premiumremodel.com";
  expect(googleCalendarBrowserOrigin(dashboard, canonical, dashboard)).toBe(
    dashboard,
  );
  expect(googleCalendarBrowserOrigin(canonical, canonical, dashboard)).toBe(
    canonical,
  );
  for (const host of [
    "https://attacker.example",
    "https://dashboard.premiumremodel.com.attacker.example",
    "http://dashboard.premiumremodel.com",
  ]) {
    expect(googleCalendarBrowserOrigin(host, canonical, dashboard)).toBe(
      canonical,
    );
  }
});

test("calendar OAuth errors return to My account instead of the setup checklist", async ({
  request,
}) => {
  const response = await request.get(
    "/api/google-calendar/callback?error=access_denied",
    { maxRedirects: 0 },
  );
  expect(response.status()).toBe(302);
  const destination = new URL(response.headers().location);
  expect(destination.searchParams.get("view")).toBe("Settings");
  expect(destination.hash).toBe("#account");
});
