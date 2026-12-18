import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import {
  businessConfigSchema,
  defaultRoleNavigation,
  defaultRolePermissions,
} from "../lib/business-config-schema";

const fixture = () =>
  businessConfigSchema.parse({
    profile: {
      name: "Cedar Home Services",
      logoUrl: "",
      email: "office@example.com",
    },
    features: {},
    modules: { agreements: true, payments: true },
    compliance: {},
    regional: { timezone: "America/Chicago" },
    quotePreferences: {},
    navigation: defaultRoleNavigation().owner,
    roleNavigation: defaultRoleNavigation(),
    rolePermissions: defaultRolePermissions(),
  });

async function mountSettings(
  page: import("@playwright/test").Page,
  role = "owner",
) {
  let config = fixture();
  const patches: Record<string, unknown>[] = [];
  const script = (
    await build({
      stdin: {
        contents: `import {createElement} from 'react'; import {createRoot} from 'react-dom/client'; import Panel from './components/settings-panel';
      fetch('/fixture-config').then(r => r.json()).then(config => createRoot(document.getElementById('root')).render(createElement(Panel, {
        user: {id:'fixture',name:'Alex',email:'alex@example.com',group:${JSON.stringify(role)},role:'admin'},config,demo:false,alerts:[],onSaveAlert:async()=>{},onRemoveAlert:()=>{}
      })));`,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      platform: "browser",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [
        {
          name: "next-fixture",
          setup(build) {
            build.onResolve(
              { filter: /^next\/(navigation|link)$/ },
              (args) => ({ path: args.path, namespace: "next-fixture" }),
            );
            build.onLoad(
              { filter: /.*/, namespace: "next-fixture" },
              (args) => ({
                contents:
                  args.path === "next/navigation"
                    ? "export function useRouter(){ return {refresh(){}} }"
                    : "import {createElement} from 'react'; export default function Link(props){ return createElement('a',props) }",
                loader: "js",
                resolveDir: process.cwd(),
              }),
            );
          },
        },
      ],
    })
  ).outputFiles[0].text;
  const css = ["globals", "theme", "checkboxes", "settings"]
    .map((name) => readFileSync(`app/${name}.css`, "utf8"))
    .join("\n");
  await page.route("http://settings.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/fixture-config") return route.fulfill({ json: config });
    if (path === "/component.js")
      return route.fulfill({ contentType: "text/javascript", body: script });
    if (path === "/styles.css")
      return route.fulfill({ contentType: "text/css", body: css });
    if (path === "/api/business-config") {
      const input = route.request().postDataJSON();
      patches.push(input);
      config = businessConfigSchema.parse({ ...config, ...input });
      return route.fulfill({ json: config });
    }
    if (path.startsWith("/api/"))
      return route.fulfill({
        json: { configured: false, connected: false, canManage: true },
      });
    return route.fulfill({
      contentType: "text/html",
      body: '<html data-theme="light"><head><link rel="stylesheet" href="/styles.css"></head><body style="padding:24px"><div id="root"></div><script src="/component.js"></script></body></html>',
    });
  });
  await page.goto("http://settings.test/");
  await expect(page.locator("#settings-section-heading")).toHaveText(
    role === "crew" ? "My account" : "Company",
  );
  return { patches };
}

test("company settings preserve edits across sections and save only changed domains", async ({
  page,
}) => {
  const { patches } = await mountSettings(page);
  await page
    .getByLabel("Company name", { exact: true })
    .fill("Cedar Renovations");
  await page.getByRole("button", { name: "Email & text", exact: true }).click();
  await page.getByLabel("Default email format").selectOption("text");
  await page
    .getByLabel("Company signature fallback")
    .fill("Alex Reed\nOwner · Cedar Renovations");
  await page.getByRole("button", { name: "Company", exact: true }).click();
  await expect(page.getByLabel("Company name", { exact: true })).toHaveValue(
    "Cedar Renovations",
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(Object.keys(patches[0]).sort()).toEqual(["communications", "profile"]);
  await expect(page.getByLabel("Company name", { exact: true })).toHaveValue(
    "Cedar Renovations",
  );
  await page.getByRole("button", { name: "Email & text", exact: true }).click();
  await expect(page.getByLabel("Default email format")).toHaveValue("text");
  await expect(page.getByLabel("Company signature fallback")).toHaveValue(
    "Alex Reed\nOwner · Cedar Renovations",
  );
});

test("settings search finds signatures, previews merge variables, and keeps technical tools collapsed", async ({
  page,
}) => {
  await mountSettings(page);
  await expect(
    page.getByRole("button", { name: "Developer tools", exact: true }),
  ).toBeHidden();
  await page.getByLabel("Search settings").fill("signature");
  await page.getByRole("button", { name: "Email & text", exact: true }).click();
  await page
    .getByRole("button", { name: "Preview with sample customer", exact: true })
    .first()
    .click();
  await expect(page.locator(".settings-message-sample")).toContainText(
    "Hi Jordan,",
  );
  await expect(page.locator(".settings-message-sample")).toContainText(
    "Cedar Home Services",
  );
  await expect(page.locator(".settings-message-sample")).not.toContainText(
    "{{",
  );
  await page
    .getByRole("button", { name: "Quotes & payments", exact: true })
    .click();
  await expect(page.getByLabel("Make checks payable to")).toBeVisible();
  await expect(page.getByLabel("Quote payment terms")).toBeVisible();
  await page.getByLabel("Search settings").fill("HELP");
  await expect(page.getByLabel("Compliance help email")).toHaveCount(0);
});

test("mobile settings fit the viewport and personal roles see only their settings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountSettings(page);
  await page
    .getByLabel("Settings section", { exact: true })
    .selectOption("communications");
  await expect(page.getByLabel("Company signature fallback")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByLabel("Settings section", { exact: true })
    .selectOption("access");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("crew cannot see company or advanced editors", async ({ page }) => {
  await mountSettings(page, "crew");
  await expect(
    page.getByRole("button", { name: "Company", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Developer tools", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "My account", exact: true }),
  ).toBeVisible();
});

test("disabling a feature keeps its payment provider configuration for restoration", async ({
  page,
}) => {
  await mountSettings(page);
  await page.locator(".settings-advanced-nav > summary").click();
  await page
    .getByRole("button", { name: "Enabled features", exact: true })
    .click();
  const payments = page
    .locator(".business-module-option")
    .filter({ hasText: "Payments" })
    .getByRole("checkbox");
  await payments.uncheck();
  await page
    .getByRole("button", { name: "Quotes & payments", exact: true })
    .click();
  await expect(page.getByLabel("Payment method for online links")).toHaveValue(
    "stripe",
  );
  await expect(
    page.getByLabel("Payment method for online links"),
  ).toBeDisabled();
  await page.locator(".settings-advanced-nav > summary").click();
  await page
    .getByRole("button", { name: "Enabled features", exact: true })
    .click();
  await payments.check();
  await page
    .getByRole("button", { name: "Quotes & payments", exact: true })
    .click();
  await expect(page.getByLabel("Payment method for online links")).toHaveValue(
    "stripe",
  );
  await expect(
    page.getByLabel("Payment method for online links"),
  ).toBeEnabled();
});

test("portal hours, schedule publishing and requests survive the real editor save and reload", async ({
  page,
}) => {
  const { patches } = await mountSettings(page);
  const open = () =>
    page.getByRole("button", { name: "Customer portal", exact: true }).click();
  await open();
  await page.getByLabel("Working hours").fill("Monday–Thursday, 8–4");
  await page.getByLabel("Tasks on the calendar").selectOption("shared");
  await page.getByLabel("Allow new service requests").uncheck();
  await page
    .getByLabel("Include task descriptions and scope details")
    .uncheck();
  const refresh = page.waitForResponse("http://settings.test/fixture-config");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toMatchObject({
    portal: {
      tasks: "shared",
      descriptions: false,
      requests: false,
      workingHours: "Monday–Thursday, 8–4",
    },
  });
  await refresh;
  await open();
  await expect(page.getByLabel("Working hours")).toHaveValue(
    "Monday–Thursday, 8–4",
  );
  await expect(page.getByLabel("Allow new service requests")).not.toBeChecked();
});

test("project type rows support editing, default selection and removal on mobile", async ({
  page,
}) => {
  const { patches } = await mountSettings(page);
  const list = page.getByRole("list", { name: "Project types" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(
    list.getByRole("button", { name: "Remove General" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Add project type" }).click();
  const input = page.getByRole("textbox", { name: "Project type name" });
  await input.fill(" general ");
  await expect(list.getByRole("alert")).toContainText("already exists");
  await expect(
    list.getByRole("button", { name: "Done editing" }),
  ).toBeDisabled();
  await input.fill("Commercial");
  await input.press("Enter");
  await list.getByRole("radio", { name: "Set Commercial as default" }).check();
  await list.getByRole("button", { name: "Rename Commercial" }).click();
  await input.fill(" Commercial projects ");
  await list.getByRole("button", { name: "Done editing" }).click();
  const selected = list.getByRole("radio", {
    name: "Set Commercial projects as default",
  });
  await expect(selected).toBeChecked();
  await page.setViewportSize({ width: 375, height: 800 });
  await list.screenshot({ path: "output/settings/types-mobile.png" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  expect(
    await list.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "Add project type" }).click();
  await input.fill("Discard");
  await input.press("Escape");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: "Remove General" }).click();
  await expect(selected).toBeChecked();
  const refresh = page.waitForResponse("http://settings.test/fixture-config");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await refresh;
  await expect(selected).toBeChecked();
  expect(patches).toEqual([
    {
      projectTypes: {
        options: ["Commercial projects"],
        defaultType: "Commercial projects",
      },
    },
  ]);
});
