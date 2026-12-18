import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import {
  defaultProjectTypes,
  premiumProjectTypes,
  projectTypesSchema,
  projectTypeOptions,
  resolveProjectType,
  validateProjectType,
} from "../lib/project-types";
import { quotePrefillFromLead } from "../lib/leads";
import {
  importedQuoteSchema,
  parseInvestmentBreakdown,
  suggestedCombinedName,
} from "../lib/quote-import";
import type { Lead } from "../lib/types";

const custom = { options: ["Heating", "Tune-up"], defaultType: "Tune-up" };

test("project type configuration validates unique labels and an available default", () => {
  expect(projectTypesSchema.parse(custom)).toEqual(custom);
  for (const value of [
    { options: [], defaultType: "" },
    { options: ["Heating", "heating"], defaultType: "Heating" },
    { options: ["Heating"], defaultType: "Bathroom" },
    { options: ["Two\nlines"], defaultType: "Two\nlines" },
  ])
    expect(projectTypesSchema.safeParse(value).success).toBe(false);
  expect(defaultProjectTypes).toEqual({
    options: ["General"],
    defaultType: "General",
  });
  expect(premiumProjectTypes.options).toEqual(
    expect.arrayContaining([
      "Garage & ADU",
      "Deck",
      "Roofing",
      "Siding",
      "Windows",
      "Addition",
    ]),
  );
});

test("removed labels remain editable and filterable only for historical work", () => {
  expect(projectTypeOptions(custom, ["Legacy roof", "Heating", ""])).toEqual([
    "Heating",
    "Tune-up",
    "Legacy roof",
  ]);
  expect(validateProjectType("Legacy roof", custom, "Legacy roof")).toBe(
    "Legacy roof",
  );
  expect(() => validateProjectType("Legacy roof", custom)).toThrow(
    "configured project type",
  );
  expect(validateProjectType("heating", custom)).toBe("Heating");
});

test("lead prefill uses each organization's configured labels and default", () => {
  const lead = {
    name: "Jordan",
    project: "Heating repair",
    projectDescription: "Repair request",
  } as Lead;
  expect(quotePrefillFromLead(lead, undefined, custom).category).toBe(
    "Heating",
  );
  expect(
    quotePrefillFromLead(
      { ...lead, project: "Kitchen remodel" },
      undefined,
      custom,
    ).category,
  ).toBe("Tune-up");
  expect(resolveProjectType("Garage conversion", premiumProjectTypes)).toBe(
    "Garage & ADU",
  );
  expect(resolveProjectType("Kitchen remodel", defaultProjectTypes)).toBe(
    "General",
  );
});

test("quote import accepts configured custom categories without a remodeling-only enum", () => {
  const draft = importedQuoteSchema.parse({
    fileName: "Heating.pdf",
    name: "Heating installation",
    client: "Jordan",
    address: "",
    category: "Heating",
    description: "",
    quoteNotes: "",
    expectedTotal: 100,
    rows: [{ title: "Installation", amount: 100, sectionName: "Heating" }],
  });
  expect(validateProjectType(draft.category, custom)).toBe("Heating");
  expect(() => validateProjectType("Kitchen", custom)).toThrow();
});

async function mountForm(
  page: import("@playwright/test").Page,
  kind: "quote" | "project",
  historical = false,
) {
  const script = (
    await build({
      stdin: {
        contents: `import {createElement} from 'react'; import {createRoot} from 'react-dom/client'; import {BusinessProvider} from './components/business-context'; import {EntityForm} from './components/entity-form'; import {demoWorkspace} from './lib/demo';
      const workspace=demoWorkspace(); const entity=${historical ? '{...workspace.projects[0],category:"Legacy roof"}' : "undefined"};
      createRoot(document.getElementById('root')).render(createElement(BusinessProvider,{config:{profile:{addressPriority:"nationwide"},projectTypes:${JSON.stringify(custom)}}},createElement(EntityForm,{editor:{kind:${JSON.stringify(kind)},entity},workspace,demo:true,onSave:async()=>({}),onContactPhotoChanged:()=>{},onClose:()=>{}})));`,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      platform: "browser",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
    })
  ).outputFiles[0].text;
  await page.setContent('<html><body><div id="root"></div></body></html>');
  await page.addScriptTag({ content: script });
}

test("new quote and project forms use configured defaults while existing removed labels survive", async ({
  page,
}) => {
  for (const kind of ["quote", "project"] as const) {
    await mountForm(page, kind);
    const type = page.getByLabel("Project type");
    await expect(type).toHaveValue("Tune-up");
    await expect(type.locator("option")).toHaveText(["Heating", "Tune-up"]);
  }
  await mountForm(page, "project", true);
  const existing = page.getByLabel("Project type");
  await expect(existing).toHaveValue("Legacy roof");
  await expect(existing.locator("option")).toHaveText([
    "Heating",
    "Tune-up",
    "Legacy roof",
  ]);
});

test("numbered import titles use the configured type for any trade", () => {
  const proposal = [
    "Jordan | 123 Example Street",
    "INVESTMENT BREAKDOWN",
    "Labor and construction costs Amount",
    "Service $100",
    "TOTAL LABOR AND CONSTRUCTION COSTS $100",
    "OWNER ACCEPTANCE",
  ].join("\n");
  for (const category of ["Heating", "Bathroom", "Tune-up", "AC (central)"]) {
    const settings = { options: [category], defaultType: category };
    const drafts = [1, 2].map((n) =>
      parseInvestmentBreakdown(
        [proposal],
        category + "_" + n + ".pdf",
        settings,
      ),
    );
    expect(suggestedCombinedName(drafts)).toBe(
      "Jordan — " + category + " 1 & " + category + " 2 Quote",
    );
  }
});
