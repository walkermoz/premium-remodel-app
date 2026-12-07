import { expect, test } from "@playwright/test";

test("Marketing preview opens without contacting Gmail or sending email", async ({
  page,
}) => {
  const outbound: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/api/marketing") ||
      request.url().includes("/api/google-mail")
    )
      outbound.push(request.url());
  });
  await page.goto("/demo?view=Marketing");
  await expect(
    page.getByRole("region", { name: "Marketing email" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Campaigns" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "New campaign" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New campaign" }).click();
  await expect(page.getByText("How would you like to send?")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Audience", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /Bulk send/ }).click();
  await expect(page.getByText("FORMATTED DRAFT PREVIEW")).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="Formatted draft email"]').locator("img"),
  ).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="Formatted draft email"]').locator("h1"),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      page
        .frameLocator('iframe[title="Formatted draft email"]')
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Select all contacts" }).click();
  await expect(page.getByText(/1 selected/)).toBeVisible();
  expect(outbound).toEqual([]);
});

test("Individual send previews CSV rows and a prepared draft", async ({
  page,
}) => {
  await page.goto("/demo?view=Marketing");
  await page.getByRole("button", { name: "New campaign" }).click();
  await page.getByRole("button", { name: /Individual send/ }).click();
  await page
    .getByRole("textbox", { name: "Campaign name" })
    .fill("Local introductions");
  await page
    .locator('input[type="file"][accept=".csv,text/csv"]')
    .setInputFiles({
      name: "companies.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "email,company_name,contact_name,notes\nhello@example.com,Sample Plumbing,Jordan,Local plumber\n",
      ),
    });
  await expect(page.getByText("1 company row")).toBeVisible();
  await page.getByRole("button", { name: /Import and prepare drafts/ }).click();
  await expect(page.getByText("Sample Plumbing")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Writing instructions/ }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("region", { name: "Contacts", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Email settings", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit prompt" }).click();
  await page
    .getByRole("textbox", { name: "What should the notes say?" })
    .fill(
      "Introduce our remodeling company to this local business and invite a reply about future projects.",
    );
  await page.getByRole("textbox", { name: "Sign off as" }).fill("Alex Morgan");
  await page.getByRole("button", { name: "Save prompt" }).click();
  await expect(
    page.getByText(
      "Introduce our remodeling company to this local business and invite a reply about future projects.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: /Writing instructions/ }).click();
  await expect(
    page.getByRole("button", { name: /Writing instructions/ }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("button", { name: "Send 1 approved email" }),
  ).toBeEnabled();
  expect(
    (
      await page
        .getByRole("button", { name: "Send 1 approved email" })
        .boundingBox()
    )?.height,
  ).toBeLessThanOrEqual(40);
  await page.getByRole("button", { name: /Sample Plumbing/ }).click();
  await expect(page.getByRole("textbox", { name: "Subject" })).toHaveValue(
    "A quick introduction for Sample Plumbing",
  );
  await expect(
    page.getByRole("button", { name: "Regenerate draft" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue(/Thanks,\s*Alex Morgan$/);
  await page.getByRole("button", { name: "Preview email" }).click();
  await expect(
    page
      .frameLocator('iframe[title="Rendered email body"]')
      .locator("p")
      .filter({ hasText: "Thanks," }),
  ).toHaveText(/Thanks,\s*Alex Morgan/);
  await expect(
    page.getByRole("dialog", { name: "Email preview" }),
  ).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="Rendered email body"]').locator("img"),
  ).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="Rendered email body"]').locator("h1"),
  ).toHaveCount(0);
  await expect(
    page
      .frameLocator('iframe[title="Rendered email body"]')
      .locator("p")
      .filter({ hasText: "Best regards," }),
  ).toHaveCount(0);
  await expect(
    page
      .frameLocator('iframe[title="Rendered email body"]')
      .locator("p")
      .filter({ hasText: "Thanks," }),
  ).toHaveCount(1);
  await expect(
    page.frameLocator('iframe[title="Rendered email body"]').locator("body"),
  ).not.toContainText("Advertisement");
  await expect(
    page.frameLocator('iframe[title="Rendered email body"]').locator("body"),
  ).not.toContainText("Unsubscribe from marketing emails");
  expect(
    (await page.locator('iframe[title="Rendered email body"]').boundingBox())
      ?.width,
  ).toBeGreaterThan(600);
  await expect
    .poll(() =>
      page
        .frameLocator('iframe[title="Rendered email body"]')
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  const emailFrame = page.locator('iframe[title="Rendered email body"]');
  await emailFrame.evaluate((iframe: HTMLIFrameElement) => {
    iframe.style.height = "200px";
  });
  await expect
    .poll(() =>
      page
        .frameLocator('iframe[title="Rendered email body"]')
        .locator("a")
        .first()
        .evaluate(
          (link: HTMLAnchorElement) => getComputedStyle(link).pointerEvents,
        ),
    )
    .toBe("none");
  await emailFrame.hover();
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() =>
      page
        .frameLocator('iframe[title="Rendered email body"]')
        .locator("body")
        .evaluate(
          (body: HTMLBodyElement) =>
            body.ownerDocument.defaultView?.scrollY || 0,
        ),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Close email preview" }).click();
  await page.getByRole("button", { name: "Send 1 approved email" }).click();
  await expect(page.getByText("Review 1 approved email")).toBeVisible();
  expect(
    (await page.locator('iframe[title="Rendered email body"]').boundingBox())
      ?.width,
  ).toBeGreaterThan(600);
  await expect(
    page.getByRole("button", { name: "Send 1 approved", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close email preview" }).click();
  const editedMessage =
    "Hi Jordan,\n\nCould we discuss partnering on a future project?\n\nThanks,\nAlex Morgan";
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill(editedMessage);
  await expect(
    page.getByRole("button", { name: "Skip", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Subject", exact: true }),
  ).toHaveValue("A quick introduction for Sample Electric");
  await expect(
    page.getByRole("button", { name: /Sample Plumbing/ }),
  ).toContainText("ready");
  await expect(
    page.getByRole("button", { name: /Sample Electric/ }),
  ).toContainText("pending");
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: /Sample Plumbing/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue(editedMessage);
  await page
    .getByRole("combobox", { name: "Email format", exact: true })
    .selectOption("text");
  await page
    .getByRole("button", { name: "Preview email", exact: true })
    .click();
  await expect(
    page.frameLocator('iframe[title="Rendered email body"]').locator("img"),
  ).toHaveCount(0);
  await expect(
    page.frameLocator('iframe[title="Rendered email body"]').locator("body"),
  ).toHaveText(editedMessage);
  await page.getByRole("button", { name: "Close email preview" }).click();
  await page
    .getByRole("combobox", { name: "Email format", exact: true })
    .selectOption("branded");

  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  const addDialog = page.getByRole("dialog", {
    name: "Add contact",
    exact: true,
  });
  await addDialog
    .getByRole("textbox", { name: "Email", exact: true })
    .fill("new.person@example.com");
  await addDialog
    .getByRole("textbox", { name: "Contact name", exact: true })
    .fill("New Person");
  await addDialog
    .getByRole("textbox", { name: "Company", exact: true })
    .fill("New Partner");
  await addDialog
    .getByRole("button", { name: "Add contact", exact: true })
    .click();
  await expect(page.getByRole("button", { name: /New Partner/ })).toContainText(
    "needs generation",
  );
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await addDialog
    .getByRole("textbox", { name: "Email", exact: true })
    .fill("JORDAN@SAMPLEPLUMBING.COM");
  await expect(addDialog.getByRole("status")).toHaveText(
    "0 new contacts. 1 duplicates ignored.",
  );
  await expect(
    addDialog.getByRole("button", { name: "Add contact", exact: true }),
  ).toBeDisabled();
  await addDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const importDialog = page.getByRole("dialog", {
    name: "Import additional contacts",
    exact: true,
  });
  await importDialog.getByLabel("Additional CSV").setInputFiles({
    name: "additional.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "email,company_name\nnew.person@example.com,Wrong Name\nnewcsv@example.com,CSV Partner\nNEWCSV@example.com,CSV Duplicate\na.person+tag@gmail.com,Gmail Partner\naperson@googlemail.com,Gmail Duplicate\n",
    ),
  });
  await expect(importDialog.getByRole("status")).toHaveText(
    "2 new contacts. 3 duplicates ignored.",
  );
  await importDialog
    .getByRole("button", { name: "Import contacts", exact: true })
    .click();
  await expect(page.getByRole("button", { name: /CSV Partner/ })).toContainText(
    "needs generation",
  );
  await expect(
    page.getByRole("button", { name: /Gmail Partner/ }),
  ).toContainText("needs generation");
  await expect(
    page.getByRole("button", {
      name: /Wrong Name|CSV Duplicate|Gmail Duplicate/,
    }),
  ).toHaveCount(0);
  await page.screenshot({
    path: ".local/marketing-options-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.screenshot({
    path: ".local/marketing-workspace-dark.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("heading", { name: "Local business introductions", exact: true })
    .scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: ".local/marketing-workspace-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await expect(addDialog).toBeVisible();
  expect((await addDialog.boundingBox())!.width).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: ".local/marketing-add-mobile.png",
    animations: "disabled",
  });
  await addDialog.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("Marketing API requires a workspace login", async ({ request }) => {
  expect((await request.get("/api/marketing")).status()).toBe(401);
  expect((await request.get("/api/marketing/senders/connect")).status()).toBe(
    401,
  );
  expect(
    (
      await request.post("/api/marketing", {
        headers: {
          Origin: `http://localhost:${process.env.PLAYWRIGHT_PORT || 3100}`,
        },
        data: {
          action: "sendNext",
          campaignId: "00000000-0000-4000-8000-000000000000",
        },
      })
    ).status(),
  ).toBe(401);
});
