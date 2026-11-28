import { test, expect, password } from "./supabase-fixture";
const cloud = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
const headers = { Origin: "http://localhost:3100" };
test.use({ channel: "chromium" });

test("signed quote status is protected and fits the mobile list", async ({
  page,
}) => {
  await page.goto("/demo?scenario=quote-project-handoff&view=Quotes");
  const status = page.getByRole("combobox", {
    name: "Status for Willowbrook kitchen remodel",
  });
  await expect(status).toBeDisabled();
  await expect(status).toHaveValue("Accepted");
  await expect(page).not.toHaveURL(/project=/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(status).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(status).toHaveValue("Accepted");
});

cloud(
  "list status saves through the quote status endpoint without opening or converting the quote",
  async ({ company, page }) => {
    const api = page.request;
    expect(
      (
        await api.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
    const created = await api.post("/api/workspace", {
      headers,
      data: {
        kind: "quote",
        data: {
          name: "List status kitchen",
          client: "Sample Customer",
          address: "100 Test Lane",
          category: "Kitchen",
          status: "Draft",
          description: "Cabinet work",
          startDate: "",
          endDate: "",
          cover: "",
        },
      },
    });
    expect(created.status()).toBe(201);
    const quote = await created.json();
    expect(
      (
        await api.post("/api/workspace", {
          headers,
          data: {
            kind: "scope",
            data: {
              projectId: quote.id,
              title: "Cabinet work",
              quantity: 1,
              unit: "job",
              estimate: 1000,
              subCost: 0,
              materialCost: 0,
              contractorId: "",
              status: "To do",
            },
          },
        })
      ).status(),
    ).toBe(201);
    await page.goto("/?view=Quotes");
    const status = page.getByRole("combobox", {
      name: "Status for List status kitchen",
    });
    await status.selectOption("Accepted");
    await expect(status).toHaveValue("Accepted");
    await expect(status).toBeEnabled();
    await expect(page).not.toHaveURL(/project=/);
    await page.reload();
    await expect(status).toHaveValue("Accepted");
    const workspace = await (await api.get("/api/workspace")).json();
    expect(
      workspace.quotes.find((q: { id: string }) => q.id === quote.id)
        .acceptanceMethod,
    ).toBe("staff_marked");
    expect(workspace.projects).toHaveLength(0);
    await page.route(`**/api/quotes/${quote.id}/status`, (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Quote changed. Refresh before saving.",
        }),
      }),
    );
    await status.selectOption("Declined");
    await expect(
      page.getByRole("alert").filter({ hasText: "Quote changed." }),
    ).toContainText("Quote changed. Refresh before saving.");
    await expect(status).toHaveValue("Accepted");
  },
);
