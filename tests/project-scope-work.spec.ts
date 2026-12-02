import { test, expect, password } from "./supabase-fixture";
import { demoWorkspace } from "@/lib/demo";
import { calendarEntries } from "@/lib/calendar";
import { preserveScopeCosts } from "@/lib/project-finances";
import { schemas } from "@/lib/schemas";

function fixture() {
  const workspace = demoWorkspace();
  const project = workspace.projects[0];
  workspace.projects = [{ ...project, startDate: "", endDate: "" }];
  workspace.tasks = [];
  workspace.leads = [];
  workspace.scope = [
    {
      ...workspace.scope[0],
      projectId: project.id,
      title: "Install project cabinets",
      status: "To do",
      contractorId: workspace.contractors[0].id,
      dueDate: "",
    },
  ];
  return workspace;
}

test("scope dates validate, survive older editors, and appear once on the right calendar", () => {
  const workspace = fixture();
  const item = { ...workspace.scope[0], dueDate: "2026-12-05" };
  expect(
    schemas.scope.safeParse({ ...item, dueDate: "2026-02-30" }).success,
  ).toBe(false);
  expect(
    schemas.scope.parse(
      preserveScopeCosts({ ...item, dueDate: undefined }, item),
    ).dueDate,
  ).toBe(item.dueDate);
  expect(
    schemas.scope.parse(preserveScopeCosts({ ...item, dueDate: "" }, item))
      .dueDate,
  ).toBe("");
  workspace.scope = [
    item,
    { ...item, id: "other-project-scope", projectId: "other-project" },
  ];
  expect(
    calendarEntries(workspace, item.projectId).map((entry) => entry.id),
  ).toEqual([`scope:${item.id}`]);
  workspace.scope[0].status = "Done";
  expect(calendarEntries(workspace)).toHaveLength(0);
  expect(calendarEntries(workspace, item.projectId, true)[0].completed).toBe(
    true,
  );
  workspace.scope[0].dueDate = "";
  expect(calendarEntries(workspace, item.projectId, true)).toHaveLength(0);
});

test("project scope fields edit in place and save independently across both tables and calendars", async ({
  page,
}) => {
  const workspace = fixture();
  const item = workspace.scope[0];
  await page.clock.setFixedTime(new Date("2026-12-01T16:00:00Z"));
  await page.addInitScript((data) => {
    if (!localStorage.getItem("premium-remodel-sample-v1"))
      localStorage.setItem("premium-remodel-sample-v1", JSON.stringify(data));
  }, workspace);
  await page.goto(`/demo?view=Projects&project=${item.projectId}`);
  const status = page.getByRole("combobox", {
    name: `Status for ${item.title}`,
    exact: true,
  });
  const contractor = page.getByRole("combobox", {
    name: `Subcontractor for ${item.title}`,
    exact: true,
  });
  const date = page.getByLabel(`Calendar date for ${item.title}`, {
    exact: true,
  });
  await status.selectOption("In progress");
  await expect(status).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!)
            .scope[0].status,
      ),
    )
    .toBe("In progress");
  await date.fill("2026-12-05");
  await date.press("Enter");
  await expect(date).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!)
            .scope[0].dueDate,
      ),
    )
    .toBe("2026-12-05");
  await contractor.selectOption("");
  await expect(contractor).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: /Scope & costs/ }).click();
  await expect(status).toHaveValue("In progress");
  await expect(contractor).toHaveValue("");
  await expect(date).toHaveValue("2026-12-05");
  await page.reload();
  await expect(date).toHaveValue("2026-12-05");
  await page
    .getByRole("tabpanel", { name: "Scope & costs" })
    .screenshot({ path: ".local/project-scope-inline.png" });
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!),
  );
  expect(saved.tasks).toHaveLength(0);
  expect(saved.scope[0]).toMatchObject({
    dueDate: "2026-12-05",
    contractorId: "",
    status: "In progress",
    estimate: item.estimate,
    subCost: item.subCost,
  });
  await page.getByRole("tab", { name: /Upcoming/ }).click();
  const calendar = page.getByRole("region", {
    name: "Project calendar",
    exact: true,
  });
  await calendar
    .getByRole("button", {
      name: "Select December 5, 2026, 1 scheduled",
      exact: true,
    })
    .click();
  await calendar
    .getByRole("region", { name: "Selected day schedule" })
    .getByRole("button", { name: item.title, exact: true })
    .click();
  await expect(date).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: `Clear date for ${item.title}`, exact: true })
    .click();
  await expect(date).toBeEnabled();
  await expect(date).toHaveValue("");
  await page.getByRole("tab", { name: /Upcoming/ }).click();
  await expect(
    calendar.getByRole("button", { name: item.title, exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: /Scope & costs/ }).click();
  await contractor.selectOption(workspace.contractors[1].id);
  await expect(contractor).toBeEnabled();
  await expect(contractor).toHaveValue(workspace.contractors[1].id);
  await date.fill("2026-12-07");
  await date.press("Enter");
  await expect(date).toBeEnabled();
  await status.selectOption("Done");
  await expect(status).toBeEnabled();
  await expect(status).toHaveValue("Done");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await status.selectOption("In progress");
  await expect(status).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!)
            .scope[0].status,
      ),
    )
    .toBe("In progress");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: /^Upcoming/ })
    .click();
  const workspaceCalendar = page.getByRole("region", {
    name: "Workspace calendar",
    exact: true,
  });
  await workspaceCalendar
    .getByRole("button", {
      name: "Select December 7, 2026, 1 scheduled",
      exact: true,
    })
    .click();
  await workspaceCalendar
    .getByRole("region", { name: "Selected day schedule" })
    .getByRole("button", { name: item.title, exact: true })
    .click();
  await expect(date).toBeFocused();
  await expect(date).toHaveValue("2026-12-07");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

const cloudTest = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
cloudTest(
  "scope scheduling persists through API edits, rejects invalid dates, and publishes safe calendar fields",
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
      name: "Scheduled project",
      client: "Taylor Customer",
      clientEmail: "taylor@example.com",
      clientPhone: "",
      address: "100 Sample Lane",
      description: "Project scope scheduling",
      category: "Kitchen",
      cover: "",
      startDate: "",
      endDate: "",
      status: "Planning",
    });
    const contractor = await create("contractor", {
      name: "Cabinet installer",
      company: "Sample trades",
      trade: "Cabinetry",
      email: "",
      phone: "",
      notes: "",
    });
    const values = {
      projectId: project.id,
      title: "Scheduled cabinetry",
      details: "Install cabinets",
      quantity: 1,
      unit: "job",
      estimate: 5000,
      subCost: 2100,
      materialCost: 600,
      contractorId: contractor.id,
      status: "To do",
      dueDate: "2026-12-05",
    };
    const item = await create("scope", values);
    const invalid = await api.patch("/api/workspace", {
      headers,
      data: {
        kind: "scope",
        id: item.id,
        updatedAt: item.updatedAt,
        data: { ...values, dueDate: "2026-02-30" },
      },
    });
    expect(invalid.status()).toBe(400);
    const { dueDate: _date, ...olderEdit } = values;
    void _date;
    const edit = await api.patch("/api/workspace", {
      headers,
      data: {
        kind: "scope",
        id: item.id,
        updatedAt: item.updatedAt,
        data: { ...olderEdit, status: "In progress", contractorId: "" },
      },
    });
    expect(edit.status()).toBe(200);
    const updated = await edit.json();
    expect(updated).toMatchObject({
      dueDate: values.dueDate,
      status: "In progress",
      contractorId: "",
      subCost: 2100,
    });
    await page.goto(
      `/?view=Projects&project=${project.id}&tab=Scope%20%26%20costs`,
    );
    const date = page.getByLabel("Calendar date for Scheduled cabinetry", {
      exact: true,
    });
    await date.fill("2026-12-06");
    await page.route("**/api/workspace", async (route) => {
      if (route.request().method() === "PATCH")
        await route.fulfill({
          status: 409,
          json: {
            error: "This item changed in another window. Reload before saving.",
          },
        });
      else await route.continue();
    });
    await date.press("Enter");
    await expect(
      page.getByRole("alert").filter({ hasText: "Not saved:" }),
    ).toContainText("changed in another window");
    await expect(date).toHaveValue("2026-12-06");
    await page
      .getByRole("button", { name: "Cancel change", exact: true })
      .click();
    await expect(date).toHaveValue("2026-12-05");
    await date.fill("2026-12-06");
    await date.press("Enter");
    await expect(
      page.getByRole("button", { name: "Retry", exact: true }),
    ).toBeVisible();
    await page.unroute("**/api/workspace");
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(date).toBeEnabled();
    await expect(date).toHaveValue("2026-12-06");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const latest = (await (await api.get("/api/workspace")).json()).scope.find(
      (scope: { id: string }) => scope.id === item.id,
    );
    expect(latest.dueDate).toBe("2026-12-06");
    await create("scope", {
      ...values,
      title: "Hidden internal scope",
      customerVisible: false,
      estimate: 9876,
    });
    const promoted = await company.admin
      .from("remodel_records")
      .update({
        data: { ...project, quoteAcceptedAt: new Date().toISOString() },
      })
      .eq("organization_id", company.organizationId)
      .eq("id", project.id);
    expect(promoted.error).toBeNull();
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
      customerPage.getByRole("heading", { name: "Your calendar" }),
    ).toBeVisible();
    await expect(
      customerPage.getByText("Scheduled cabinetry", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      customerPage.getByText("Hidden internal scope", { exact: true }),
    ).toHaveCount(0);
    await customer.close();
    const cleared = await api.patch("/api/workspace", {
      headers,
      data: {
        kind: "scope",
        id: item.id,
        updatedAt: latest.updatedAt,
        data: { ...latest, dueDate: "" },
      },
    });
    expect(cleared.status()).toBe(200);
    expect((await cleared.json()).dueDate).toBe("");
  },
);
