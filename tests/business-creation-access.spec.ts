import { expect, test } from "@playwright/test";
test("business creation is available in workspace setup", async ({ page }) => {
  await page.goto("/demo?view=Settings#setup");
  await expect(
    page.getByRole("heading", { name: "Get your business ready" }),
  ).toBeVisible();
});

test("non-administrators cannot see organization settings", async ({
  page,
}) => {
  await page.goto("/demo?as=doorknocker&view=Settings");
  const categories = page.getByRole("navigation", {
    name: "Settings sections",
  });
  await expect(
    categories.getByRole("button", { name: "Setup checklist", exact: true }),
  ).toHaveCount(0);
  await expect(
    categories.getByRole("button", { name: "Company", exact: true }),
  ).toHaveCount(0);
  await expect(
    categories.getByRole("button", { name: "Connected apps", exact: true }),
  ).toHaveCount(0);
  await expect(
    categories.getByRole("button", { name: "Appearance & app", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Get your business ready" }),
  ).toHaveCount(0);
  await categories.getByRole("button", { name: /My account/ }).click();
  await expect(
    page.getByRole("heading", { name: "Account security" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Google Calendar/ }),
  ).toBeVisible();
});
