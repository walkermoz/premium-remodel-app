import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import {
  customFieldsSettingsSchema,
  normalizeCustomFieldValues,
  customFieldValuesSchema,
} from "../lib/custom-fields";
import { clientQuoteRecordSchema } from "../lib/client-quote-schema";
import { workflowRecordEvents } from "../lib/workflows/domain-event-map";
import { schemas } from "../lib/schemas";

const active = "00000000-0000-4000-8000-000000000001";
const retired = "00000000-0000-4000-8000-000000000002";
const another = "00000000-0000-4000-8000-000000000003";
const settings = customFieldsSettingsSchema.parse({
  fields: [
    {
      id: active,
      label: "Internal reference",
      target: "quote",
      archived: false,
    },
    { id: retired, label: "Old reference", target: "quote", archived: true },
    {
      id: another,
      label: "Contact-only field",
      target: "contact",
      archived: false,
    },
  ],
});

test("optional custom values preserve unrelated and retired data while enforcing configured scope", () => {
  const existing = { [active]: "Original", [retired]: "Retained" };
  expect(
    normalizeCustomFieldValues(undefined, settings, "quote", existing),
  ).toEqual(existing);
  expect(
    normalizeCustomFieldValues(
      { [active]: "Updated" },
      settings,
      "quote",
      existing,
    ),
  ).toEqual({ [active]: "Updated", [retired]: "Retained" });
  expect(
    normalizeCustomFieldValues(
      { [retired]: "Retained" },
      settings,
      "quote",
      existing,
    ),
  ).toEqual(existing);
  expect(() =>
    normalizeCustomFieldValues(
      { [retired]: "Changed" },
      settings,
      "quote",
      existing,
    ),
  ).toThrow();
  expect(() =>
    normalizeCustomFieldValues(
      { [another]: "Cross-object" },
      settings,
      "quote",
    ),
  ).toThrow();
  expect(() =>
    normalizeCustomFieldValues(
      { [active]: "Cross-tenant" },
      { fields: [] },
      "quote",
    ),
  ).toThrow();
  expect(
    customFieldValuesSchema.safeParse({ [active]: "x".repeat(2001) }).success,
  ).toBe(false);
  expect(
    customFieldsSettingsSchema.safeParse({
      fields: [settings.fields[0], settings.fields[0]],
    }).success,
  ).toBe(false);
});

test("contact and quote storage accept optional fields without adding required steps", () => {
  const contact = {
    firstName: "Jordan",
    lastName: "Taylor",
    name: "Jordan Taylor",
    email: "jordan@example.com",
    phone: "",
    zip: "",
    address: "",
    source: "Manual",
  };
  expect(schemas.contact.parse(contact).customFieldValues).toBeUndefined();
  expect(
    schemas.contact.parse({
      ...contact,
      customFieldValues: { [another]: "Staff note" },
    }).customFieldValues,
  ).toEqual({ [another]: "Staff note" });
});

test("staff values are stripped from customer projection and automation/webhook changes", () => {
  const record = {
    id: active,
    name: "Quote",
    client: "Jordan",
    address: "",
    category: "General",
    status: "Sent",
    updatedAt: "2026-12-18T12:00:00Z",
    customFieldValues: { [active]: "PRIVATE REFERENCE" },
  };
  expect(clientQuoteRecordSchema.parse(record)).not.toHaveProperty(
    "customFieldValues",
  );
  const events = workflowRecordEvents({
    organizationId: another,
    kind: "quote",
    before: { ...record, status: "Draft", customFieldValues: {} },
    after: record,
    actor: { type: "user", id: retired },
  });
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain("PRIVATE REFERENCE");
  expect(events[0].payload.changes).toEqual({
    status: { from: "Draft", to: "Sent" },
  });
});

test("staff editor shows active fields and keeps retired values read-only", async ({
  page,
}) => {
  const script = (
    await build({
      stdin: {
        contents: `import {createElement} from 'react';import {createRoot} from 'react-dom/client';import Fields from './components/internal-custom-fields';createRoot(document.getElementById('root')).render(createElement(Fields,{settings:${JSON.stringify(settings)},target:'quote',values:${JSON.stringify({ [active]: "Current", [retired]: "Historical" })}}));`,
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
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  await expect(page.getByLabel("Internal reference")).toHaveValue("Current");
  await expect(page.getByLabel("Contact-only field")).toHaveCount(0);
  await page.getByText("Retired field values", { exact: true }).click();
  const old = page.getByLabel("Old reference");
  await expect(old).toHaveValue("Historical");
  await expect(old).toHaveAttribute("readonly", "");
  await expect(old).not.toHaveAttribute("name", /.+/);
});
