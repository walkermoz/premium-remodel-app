import { expect, test, type Page } from "@playwright/test";

async function buildQuote(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await page.goto("/demo?view=Quotes");
  await page.getByRole("button", { name: "New quote" }).first().click();
  const form = page.getByRole("dialog", { name: "New quote" });
  await form.getByLabel("Quote name").fill("Kitchen options");
  await form.getByLabel("Contact name").fill("Taylor Customer");
  await form.getByLabel("Email").fill("quote-archive@example.com");
  await form.getByRole("button", { name: "Create quote" }).click();
  for (const [title, price, sub, material] of [
    ["Optional cabinets", "5000", "2000", "500"],
    ["Finish carpentry", "1000", "300", "100"],
  ]) {
    await page.getByRole("button", { name: "Add Custom", exact: true }).click();
    const row = page.locator(".scope-new-row");
    await row
      .getByRole("textbox", { name: "New item", exact: true })
      .fill(title);
    await row
      .getByRole("spinbutton", {
        name: new RegExp(`Subcontractor cost:.*for ${title}`),
      })
      .fill(sub);
    await row
      .getByRole("spinbutton", {
        name: new RegExp(`Material cost:.*for ${title}`),
      })
      .fill(material);
    await row.getByLabel(`Price per job for ${title}`).fill(price);
    await row.getByRole("button", { name: "Save item", exact: true }).click();
    await expect(row).toHaveCount(0);
  }
}

test("quote items archive in place, leave bulk pricing and totals, persist, and restore on mobile", async ({
  page,
}) => {
  await buildQuote(page);
  const summary = page.locator(".quote-overview-metrics");
  await expect(summary).toContainText("$6,000.00");
  const original = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!).scope.find(
      (item: { title: string }) => item.title === "Optional cabinets",
    ),
  );
  await page.getByRole("checkbox", { name: "Select all quote items" }).check();
  await page
    .getByRole("button", { name: "Archive Optional cabinets", exact: true })
    .click();
  const archived = page.locator(".scope-summary-row.scope-work-archived");
  await expect(archived).toHaveCount(1);
  await expect(archived).toContainText("Archived");
  await expect(
    archived.getByRole("button", {
      name: "Edit Optional cabinets",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(archived.getByRole("checkbox")).toBeDisabled();
  await expect(summary).toContainText("$1,000.00");
  await expect(summary).toContainText("$400.00");
  await expect(summary).toContainText("$600.00");
  await expect(summary).toContainText("1 items");
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  await expect(page.getByText("Selected items price: $620")).toBeVisible();
  await page
    .locator(".scope-grid")
    .screenshot({ path: ".local/quote-archive-preview.png" });
  await page.reload();
  await expect(archived).toHaveCount(1);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!).scope.find(
      (item: { title: string }) => item.title === "Optional cabinets",
    ),
  );
  expect(saved).toMatchObject({
    ...original,
    archived: true,
    updatedAt: expect.any(String),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Restore Optional cabinets", exact: true })
    .click();
  await expect(archived).toHaveCount(0);
  await expect(summary).toContainText("$6,000.00");
  await expect(summary).toContainText("$2,900.00");
  await expect(summary).toContainText("$3,100.00");
});

test("archiving an expanded quote item saves its edits and accepted quotes cannot archive", async ({
  page,
}) => {
  await buildQuote(page);
  await page
    .getByRole("button", { name: "Edit Optional cabinets", exact: true })
    .click();
  const editor = page.locator(".scope-inspector-row:not(.scope-new-row)");
  await editor
    .getByLabel("Details for Optional cabinets")
    .fill("Revised cabinet selection");
  await editor.getByLabel("Price per job for Optional cabinets").fill("5500");
  await page
    .getByRole("button", { name: "Archive Optional cabinets", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(
    page.locator(".scope-summary-row.scope-work-archived"),
  ).toHaveCount(1);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!).scope.find(
      (item: { title: string }) => item.title === "Optional cabinets",
    ),
  );
  expect(saved).toMatchObject({
    archived: true,
    estimate: 5500,
    subCost: 2000,
    materialCost: 500,
    details: "Revised cabinet selection",
  });
  await page
    .getByRole("button", { name: "Archive Finish carpentry", exact: true })
    .click();
  await expect(page.locator(".quote-price")).toContainText("$0.00");
  await expect(
    page.getByRole("checkbox", { name: "Select all quote items" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Create project", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Restore Optional cabinets", exact: true })
    .click();
  await expect(page.locator(".quote-price")).toContainText("$5,500.00");
  await page
    .getByLabel("Quote status", { exact: true })
    .selectOption("Accepted");
  await expect(
    page.getByRole("table", { name: "Accepted quote scope" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^(Archive|Restore) / }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("table", { name: "Accepted quote scope" }),
  ).not.toContainText("Finish carpentry");
});
