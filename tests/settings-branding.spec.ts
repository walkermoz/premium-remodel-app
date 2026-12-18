import { selectSettingsSection } from "./settings-section-helper";
import { expect, test } from "@playwright/test";

test("business branding is organized and keeps edits while browsing settings", async ({
  page,
}) => {
  await page.goto("/demo?view=Settings");
  await selectSettingsSection(page, "Branding");
  await expect(
    page.getByRole("heading", { name: "Branding", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Primary logo", { exact: true })).toBeVisible();
  await expect(
    page.getByText("White / reversed logo", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Square mark", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Client portal banner", { exact: true }),
  ).toBeVisible();

  await expect(page.getByLabel("Primary logo URL")).toHaveCount(0);
  await selectSettingsSection(page, "Company");
  const name = page.getByLabel("Company name");
  await name.fill("Premium Remodel Preview");
  await selectSettingsSection(page, "Branding");
  await expect(page.getByText("Primary logo", { exact: true })).toBeVisible();

  await selectSettingsSection(page, "My account");
  await expect(
    page.getByRole("heading", { name: "Google Calendar", exact: true }),
  ).toBeVisible();
  await selectSettingsSection(page, "Company");
  await expect(name).toHaveValue("Premium Remodel Preview");
});

test("private brand assets require workspace access", async ({ request }) => {
  const response = await request.get("/api/business-branding/banner");
  expect(response.status()).toBe(401);
  const portal = await request.get("/api/client-quote/invalid/banner");
  expect(portal.status()).toBe(404);
});

test("brand previews show asset placement without leaving settings", async ({
  page,
}) => {
  await page.goto("/demo?view=Settings");
  await selectSettingsSection(page, "Branding");

  await page.getByRole("button", { name: "See in context" }).first().click();
  const preview = page.getByRole("dialog", { name: "Primary logo" });
  await expect(preview).toBeVisible();
  await expect(
    preview.getByRole("heading", { name: "Quote email" }),
  ).toBeVisible();
  await expect(
    preview.getByRole("heading", {
      name: "Workspace navigation · light theme",
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).not.toBeVisible();

  await page.getByRole("button", { name: "See in context" }).nth(1).click();
  await expect(
    page.getByRole("dialog", { name: "White / reversed logo" }),
  ).toContainText("Workspace navigation · dark theme");
  await page.getByRole("button", { name: "Close preview" }).click();

  await page.getByRole("button", { name: "See in context" }).nth(2).click();
  await expect(page.getByRole("dialog", { name: "Square mark" })).toContainText(
    "Workspace switcher",
  );
  await page.getByRole("button", { name: "Close preview" }).click();

  await page.getByRole("button", { name: "See in context" }).nth(3).click();
  await expect(
    page.getByRole("dialog", { name: "Client portal banner" }),
  ).toContainText("Client portal · quote page");
});
