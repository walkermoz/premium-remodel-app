import {
  settingsTestOrigin,
  selectSettingsSection,
} from "./settings-section-helper";
import { test, expect } from "@playwright/test";
import { test as databaseTest, password } from "./supabase-fixture";
import { randomUUID } from "node:crypto";

const cloudTest =
  process.env.RUN_SUPABASE_TESTS === "1" ? databaseTest : databaseTest.skip;

cloudTest(
  "disconnecting a Gmail sender preserves the same account's connected calendar",
  async ({ company, request }) => {
    const headers = {
      get Origin() {
        return settingsTestOrigin();
      },
    };
    expect(
      (
        await request.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
    const { user } = await (await request.get("/api/auth")).json();
    const googleAccountId = randomUUID();
    const email = `calendar-sender-${googleAccountId}@example.com`;
    const sender = await company.admin
      .from("remodel_marketing_senders")
      .insert({
        organization_id: company.organizationId,
        google_account_id: googleAccountId,
        google_email: email,
        connected_by: user.id,
        refresh_token_ciphertext: "must-not-be-revoked",
      });
    expect(sender.error).toBeNull();
    const calendar = await company.admin
      .from("remodel_google_calendar_connections")
      .insert({
        organization_id: company.organizationId,
        profile_id: user.id,
        google_account_id: googleAccountId,
        google_email: email,
        calendar_id: "calendar-fixture",
        refresh_token_ciphertext: "calendar-token-unchanged",
      });
    expect(calendar.error).toBeNull();
    const disconnected = await request.post("/api/marketing", {
      headers,
      data: { action: "disconnectSender", email },
    });
    expect(disconnected.status()).toBe(200);
    const removed = await company.admin
      .from("remodel_marketing_senders")
      .select("google_email")
      .eq("organization_id", company.organizationId)
      .eq("google_email", email);
    expect(removed.data).toEqual([]);
    const retained = await company.admin
      .from("remodel_google_calendar_connections")
      .select("calendar_id,refresh_token_ciphertext")
      .eq("profile_id", user.id)
      .single();
    expect(retained.data).toEqual({
      calendar_id: "calendar-fixture",
      refresh_token_ciphertext: "calendar-token-unchanged",
    });
  },
);

test("sample settings never attempt a company Gmail connection", async ({
  page,
}) => {
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/google-mail")) requests++;
  });
  await page.goto("/demo?view=Settings");
  await selectSettingsSection(page, "Connected apps");
  const section = page.getByRole("region", { name: "Company email" });
  await expect(section).toContainText("Connect in three steps");
  await expect(section).toContainText(
    "Gmail settings access for your signature",
  );
  expect(requests).toBe(0);
});

test("company Gmail and quote send routes require a workspace login", async ({
  request,
}) => {
  expect((await request.get("/api/google-mail")).status()).toBe(401);
  expect((await request.get("/api/google-mail/connect")).status()).toBe(401);
  expect(
    (
      await request.post(
        "/api/quotes/00000000-0000-4000-8000-000000000000/email",
        {
          headers: { Origin: settingsTestOrigin() },
          data: {},
        },
      )
    ).status(),
  ).toBe(401);
});
