import { test, expect, password } from "./supabase-fixture";
import { demoWorkspace } from "@/lib/demo";
import { calendarEntries } from "@/lib/calendar";
import { projectFinances, preserveScopeCosts } from "@/lib/project-finances";
import { acceptedScopeSnapshot } from "@/lib/msa-draft";
import { appearsOnCustomerQuote } from "@/lib/customer-quote-scope";
import { schemas } from "@/lib/schemas";

function fixture() {
  const data = demoWorkspace();
  const project = { ...data.projects[0], startDate: "", endDate: "" };
  data.projects = [project];
  data.tasks = [];
  data.leads = [];
  data.activities = [];
  data.scope = [
    {
      ...data.scope[0],
      projectId: project.id,
      title: "Cabinet installation",
      estimate: 5000,
      subCost: 2000,
      materialCost: 500,
      dueDate: "2026-12-05",
      endDate: "2026-12-07",
    },
    {
      ...data.scope[1],
      projectId: project.id,
      title: "Finish carpentry",
      estimate: 1000,
      subCost: 300,
      materialCost: 100,
      dueDate: "",
      endDate: "",
    },
  ];
  return data;
}

test("archived scope retains its values but drops out of financial, schedule and document inputs", () => {
  const data = fixture();
  const project = data.projects[0];
  const saved = { ...data.scope[0], archived: true };
  data.scope[0] = saved;
  expect(projectFinances(project, data.scope)).toMatchObject({
    total: 1000,
    subCosts: 300,
    materialCosts: 100,
    costs: 400,
    margin: 600,
    remaining: 1000,
  });
  expect(calendarEntries(data, project.id, true)).toHaveLength(0);
  expect(
    acceptedScopeSnapshot(data.scope, project.category).map(
      (item) => item.title,
    ),
  ).toEqual(["Finish carpentry"]);
  expect(appearsOnCustomerQuote(saved)).toBe(false);
  const { archived: _archive, ...older } = saved;
  void _archive;
  expect(schemas.scope.parse(preserveScopeCosts(older, saved)).archived).toBe(
    true,
  );
  expect(schemas.scope.safeParse({ ...saved, archived: "true" }).success).toBe(
    false,
  );
  data.scope[0] = { ...saved, archived: false };
  expect(projectFinances(project, data.scope)).toMatchObject({
    total: 6000,
    costs: 2900,
    remaining: 6000,
  });
  expect(calendarEntries(data, project.id)).toHaveLength(1);
});

test("scope archives in place, updates both project tables and totals, and restores after reload", async ({
  page,
}) => {
  const data = fixture();
  const item = data.scope[0];
  await page.clock.setFixedTime(new Date("2026-12-02T16:00:00Z"));
  await page.addInitScript((data) => {
    if (!localStorage.getItem("premium-remodel-sample-v1"))
      localStorage.setItem("premium-remodel-sample-v1", JSON.stringify(data));
  }, data);
  await page.goto(`/demo?view=Projects&project=${item.projectId}`);
  const table = page.locator(".scope-table");
  const archived = table.locator("tr.scope-work-archived");
  const totals = table.getByRole("row").filter({ hasText: "Scope totals" });
  await expect(totals).toContainText("$6,000.00");
  await page
    .getByRole("button", { name: `Archive ${item.title}`, exact: true })
    .click();
  await expect(archived).toHaveCount(1);
  await expect(archived).toContainText("$5,000.00");
  await expect(archived).toContainText("Archived");
  await expect(totals).toContainText("$1,000.00");
  await expect(totals).not.toContainText("$6,000.00");
  await expect(page.locator(".scope-metrics")).toContainText("$1,000.00");
  await expect(archived.getByRole("combobox")).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: `Schedule dates for ${item.title}`,
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: /Scope & costs/ }).click();
  await expect(archived).toHaveCount(1);
  await page.reload();
  await expect(archived).toHaveCount(1);
  await page
    .getByRole("tabpanel", { name: "Scope & costs" })
    .screenshot({ path: ".local/scope-archived-preview.png" });
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!),
  );
  expect(stored.scope[0]).toMatchObject({
    ...item,
    archived: true,
    updatedAt: expect.any(String),
  });
  await page.getByRole("tab", { name: /Upcoming/ }).click();
  await expect(
    page
      .getByRole("region", { name: "Project calendar", exact: true })
      .getByRole("button", { name: item.title, exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: /Scope & costs/ }).click();
  await page
    .getByRole("button", { name: `Restore ${item.title}`, exact: true })
    .click();
  await expect(archived).toHaveCount(0);
  await expect(totals).toContainText("$6,000.00");
  await expect(
    page.getByRole("button", {
      name: `Schedule dates for ${item.title}`,
      exact: true,
    }),
  ).toContainText("Dec 7");
  const restored = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!).scope[0],
  );
  expect(restored).toMatchObject({
    ...item,
    archived: false,
    updatedAt: expect.any(String),
  });
});

const cloudTest = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
cloudTest(
  "archive persists through the API, survives older edits, hides from the portal and can be restored",
  async ({ company, page, browser }) => {
    const api = page.request;
    const headers = { Origin: "http://localhost:3100" };
    expect(
      (
        await api.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
    const create = async (kind: string, data: Record<string, unknown>) => {
      const response = await api.post("/api/workspace", {
        headers,
        data: { kind, data },
      });
      expect(response.status(), await response.text()).toBe(201);
      return response.json();
    };
    const project = await create("project", {
      name: "Scope archive verification",
      client: "Taylor Customer",
      clientEmail: "taylor@example.com",
      clientPhone: "",
      address: "100 Sample Lane",
      description: "",
      category: "Kitchen",
      cover: "",
      startDate: "",
      endDate: "",
      status: "Planning",
    });
    const values = {
      projectId: project.id,
      title: "Optional cabinetry",
      details: "Preserve these details",
      quantity: 1,
      unit: "job",
      estimate: 5000,
      subCost: 2000,
      materialCost: 500,
      contractorId: "",
      status: "To do",
      dueDate: "2026-12-05",
      endDate: "2026-12-07",
    };
    const item = await create("scope", values);
    const update = async (data: Record<string, unknown>, updatedAt: string) =>
      api.patch("/api/workspace", {
        headers,
        data: { kind: "scope", id: item.id, updatedAt, data },
      });
    await page.goto(
      `/?view=Projects&project=${project.id}&tab=Scope%20%26%20costs`,
    );
    await page.route("**/api/workspace", async (route) => {
      if (route.request().method() === "PATCH")
        await route.fulfill({
          status: 409,
          json: { error: "This item changed in another window." },
        });
      else await route.continue();
    });
    await page
      .getByRole("button", { name: `Archive ${item.title}`, exact: true })
      .click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Not saved:" }),
    ).toContainText("another window");
    await expect(page.locator("tr.scope-work-archived")).toHaveCount(0);
    await page.unroute("**/api/workspace");
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.locator("tr.scope-work-archived")).toHaveCount(1);
    const stored = (await (await api.get("/api/workspace")).json()).scope.find(
      (row: { id: string }) => row.id === item.id,
    );
    expect(stored).toMatchObject({ ...values, archived: true });
    const older = await update(
      { ...values, details: "Edited by an older client" },
      stored.updatedAt,
    );
    expect(older.status()).toBe(200);
    const latest = await older.json();
    expect(latest.archived).toBe(true);
    const invalid = await update(
      { ...latest, archived: "yes" },
      latest.updatedAt,
    );
    expect(invalid.status()).toBe(400);
    const linkResponse = await api.post("/api/client-links", {
      headers,
      data: { projectId: project.id, kind: "project" },
    });
    expect(linkResponse.status()).toBe(201);
    const link = await linkResponse.json();
    const customer = await browser.newContext();
    const customerPage = await customer.newPage();
    await customerPage.goto(link.url);
    await expect(
      customerPage.getByRole("heading", {
        name: "No project dates are scheduled yet",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      customerPage.getByText(item.title, { exact: true }),
    ).toHaveCount(0);
    const restored = await update(
      { ...latest, archived: false },
      latest.updatedAt,
    );
    expect(restored.status()).toBe(200);
    expect(await restored.json()).toMatchObject({
      ...values,
      details: "Edited by an older client",
      archived: false,
    });
    await customerPage.reload();
    await expect(
      customerPage.getByText(item.title, { exact: true }).first(),
    ).toBeVisible();
    await customer.close();
  },
);
