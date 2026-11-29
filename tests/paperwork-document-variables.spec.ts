import { test, expect } from "@playwright/test";
import {
  agreementTemplateDefinitionSchema,
  defaultAgreementSignerRoles,
} from "@/lib/agreement-template-schema";
import {
  embeddedPaperworkFields,
  preparePaperworkText,
  renderPaperworkText,
} from "@/lib/paperwork-document-variables";
import { premiumPaperworkDefaults } from "@/lib/premium-paperwork-defaults";

const definition = agreementTemplateDefinitionSchema.parse({
  content: { title: "Project terms", blocks: [] },
  signerRoles: defaultAgreementSignerRoles,
  paperwork: { enabled: true, completion: "form" },
  fields: [
    { id: "terms", label: "Project terms", type: "multiline_text" },
    { id: "amount", label: "Allowance", type: "currency" },
    { id: "confirmed", label: "Confirmed", type: "checkbox" },
    {
      id: "selection",
      label: "Selection",
      type: "text",
      signerRoleId: "customer",
    },
  ],
});

test("field variables preserve multiline, zero and false values and use frozen currency settings", () => {
  const text =
    "Terms: {{fields.terms}}\nAllowance: {{ fields.amount }}\nConfirmed: {{fields.confirmed}}";
  const snapshot = { regional: { locale: "en-US", currency: "USD" } };
  expect(preparePaperworkText(text, snapshot, definition.fields)).toBe(text);
  expect(
    renderPaperworkText(
      text,
      definition.fields,
      new Map<string, unknown>([
        ["terms", "First line\nSecond line"],
        ["amount", 0],
        ["confirmed", false],
      ]),
      snapshot,
    ),
  ).toBe("Terms: First line\nSecond line\nAllowance: $0.00\nConfirmed: No");
  expect(
    renderPaperworkText(
      "{{fields.selection}}",
      definition.fields,
      new Map(),
      {},
    ),
  ).toBe("[Pending]");
});

test("saved values are treated as literal data and cannot recursively expand template tokens", () => {
  const text = "{{contact.name}} / {{fields.terms}}";
  const snapshot = { contact: { name: "{{fields.amount}}" } };
  expect(
    renderPaperworkText(
      preparePaperworkText(text, snapshot, definition.fields),
      definition.fields,
      new Map([["terms", "{{organization.name}}"]]),
      snapshot,
    ),
  ).toBe("{{fields.amount}} / {{organization.name}}");
});

test("unknown document variables and unavailable internal data are rejected", () => {
  for (const text of [
    "{{fields.unknown}}",
    "{{fields.__proto__}}",
    "{{quote.materialCost}}",
  ])
    expect(
      agreementTemplateDefinitionSchema.safeParse({
        ...definition,
        content: {
          title: "Terms",
          blocks: [{ id: "terms", type: "paragraph", text }],
        },
      }).success,
    ).toBe(false);
});

test("standard MSA fields are inside its PDF and custom extras remain available", () => {
  const msa = premiumPaperworkDefaults[0].definition;
  const ids = embeddedPaperworkFields({ ...msa, generatedDocument: true });
  for (const field of msa.fields) expect(ids.has(field.id)).toBe(true);
  expect(ids.has("extra_terms")).toBe(false);
  expect(
    embeddedPaperworkFields({
      ...definition,
      content: { blocks: [{ text: "{{ fields.terms }}" }] },
    }).has("terms"),
  ).toBe(true);
});
