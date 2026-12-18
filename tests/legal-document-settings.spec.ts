import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import {
  defaultLegalDocumentSettings,
  legalDocumentSettingsSchema,
  legalMsaTemplateSchema,
  frozenMsaLegalTemplate,
} from "../lib/legal-document-settings";
import { defaultMsaPaymentSchedule, msaPrefill } from "../lib/msa-draft";
import { prepareMsa } from "../lib/msa-contract";
import { buildMsaPdf } from "../lib/msa-pdf";
import {
  clientContractInvoice,
  contractInvoiceNumber,
} from "../lib/client-invoice";
import type { Project } from "../lib/types";

const at = "2026-12-18T12:00:00Z";
const scope = [
  {
    section: "General",
    title: "Configured work",
    details: "Agreed scope",
    amount: 1000,
  },
];
const project = {
  id: "12345678-1111-4111-8111-111111111111",
  name: "Kitchen renovation",
  category: "Kitchen",
  client: "Jordan Customer",
  clientEmail: "jordan@example.com",
  clientPhone: "2025550123",
  address: "10 Customer Road",
  description: "Defined work",
  quoteNumber: "42",
  quoteAcceptedAt: at,
  acceptedQuoteScope: scope,
  contractPrice: 1000,
  startDate: "",
  endDate: "",
} as Project;

test("only the original organization receives its existing MSA source", () => {
  const original = defaultLegalDocumentSettings(true);
  expect(original.msa!.generalTerms.length).toBeGreaterThan(100);
  const other = defaultLegalDocumentSettings(false);
  expect(other.msa).toBeNull();
  expect(JSON.stringify(other)).not.toMatch(/Premium|Amiable|109080/);
  original.msa!.defaultTerms.plans = "Edited";
  expect(defaultLegalDocumentSettings(true).msa!.defaultTerms.plans).not.toBe(
    "Edited",
  );
});

test("configured milestone and term defaults reach prefill, while saved quote terms win", () => {
  const legal = defaultLegalDocumentSettings(true).msa!;
  legal.paymentSchedules.kitchen = [
    { id: "first", percent: 30, milestone: "Configured deposit" },
    { id: "last", percent: 70, milestone: "Configured completion" },
  ];
  legal.defaultTerms.retainage = "Configured retainage";
  legal.permitResponsibility = "No permit required";
  const prefill = msaPrefill(project, [], legal);
  expect(prefill.paymentSchedule.map((step) => step.percent)).toEqual([30, 70]);
  expect(prefill.retainage).toBe("Configured retainage");
  expect(prefill.permitResponsibility).toBe("No permit required");
  const saved = msaPrefill(
    {
      ...project,
      msaPaymentSchedule: [
        { id: "paid", percent: 100, milestone: "Saved project terms" },
      ],
      msaContractTerms: { ...legal.defaultTerms, retainage: "Saved retainage" },
    },
    [],
    legal,
  );
  expect(saved.paymentSchedule[0].milestone).toBe("Saved project terms");
  expect(saved.retainage).toBe("Saved retainage");
  expect(
    defaultMsaPaymentSchedule({ category: "Bathroom", name: "Bath" }, legal)[2]
      .milestone,
  ).toContain("waterproofing");
  expect(
    defaultMsaPaymentSchedule(
      { category: "Custom kitchen maintenance", name: "Kitchen renovation" },
      legal,
    )[2].milestone,
  ).toBe("After the primary finishes are installed");
  legal.scheduleByProjectType["Custom service"] = "kitchen";
  expect(
    defaultMsaPaymentSchedule(
      { category: "Custom service", name: "Unrelated name" },
      legal,
    ).map((step) => step.percent),
  ).toEqual([30, 70]);
  expect(
    legalMsaTemplateSchema.safeParse({
      ...legal,
      scheduleByProjectType: { Kitchen: "kitchen", kitchen: "general" },
    }).success,
  ).toBe(false);
});

test("prepared legal source, identity and invoice identifier remain frozen after settings changes", async () => {
  const legal = legalMsaTemplateSchema.parse({
    ...defaultLegalDocumentSettings(true).msa!,
    revision: 7,
    contractorName: "Original Contract Entity LLC",
    address: "20 Recorded Street",
    entityDescription: "a registered local company",
    licenseLabel: "Recorded license 123",
    cancellationRecipient: "Recorded Recipient\n20 Recorded Street",
    generalTerms: [
      { style: "Heading 1", text: "RECORDED TERMS" },
      {
        style: "normal",
        text: "The recorded legal wording remains unchanged.",
      },
    ],
  });
  const agreement = prepareMsa(
    {
      ...project,
      msaContractTerms: legal.defaultTerms,
      msaPaymentSchedule: legal.paymentSchedules.kitchen,
      msaPermitResponsibility: legal.permitResponsibility,
    },
    [],
    {
      owner: project.client,
      ownerEmail: project.clientEmail!,
      signerTitle: "Owner",
      signatureStrokes: [],
    },
    { id: "staff", name: "Alex Staff" },
    at,
    { legalTemplate: legal, invoiceNumberPrefix: "CON-" },
  );
  const frozen = JSON.stringify(agreement);
  const roundTrip = JSON.parse(
    JSON.stringify({ builtinDocument: { kind: "premium_msa", agreement } }),
  );
  expect(roundTrip.builtinDocument.agreement.legalTemplate).toEqual(
    agreement.legalTemplate,
  );
  const revised = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--conditions=react-server",
        "--import=tsx",
        resolve("tests/fixtures/msa-revise.ts"),
      ],
      {
        input: JSON.stringify({
          document: roundTrip.builtinDocument,
          values: {
            ...Object.fromEntries(
              Object.entries(agreement.terms).map(([key, value]) => [
                `msa_${key.toLowerCase()}`,
                value,
              ]),
            ),
            msa_retainage: "Reviewed retainage",
            msa_permits: agreement.permitResponsibility,
            msa_payment_schedule: agreement.paymentSchedule
              .map((step) => `${step.percent}% — ${step.milestone}`)
              .join("\n"),
          },
          recipients: [
            {
              roleId: "staff",
              partyType: "staff",
              name: "Alex Staff",
              email: "alex@example.com",
            },
            {
              roleId: "customer",
              partyType: "customer",
              name: project.client,
              email: project.clientEmail,
            },
          ],
        }),
        encoding: "utf8",
        timeout: 60000,
      },
    ),
  );
  expect(revised.agreement.legalTemplate).toEqual(agreement.legalTemplate);
  expect(revised.agreement.invoiceNumber).toBe("CON-42");
  expect(revised.agreement.termsSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(revised.agreement.termsSha256).not.toBe(agreement.termsSha256);
  legal.contractorName = "Later Company Name";
  legal.generalTerms[1].text = "Later changed legal text";
  legal.revision = 8;
  expect(agreement.legalTemplate!.revision).toBe(7);
  expect(contractInvoiceNumber(agreement, "999", "changed-id")).toBe("CON-42");
  expect(frozenMsaLegalTemplate(agreement).contractorName).toBe(
    "Original Contract Entity LLC",
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(await buildMsaPdf(agreement)),
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts").replaceAll("\\", "/") +
      "/",
  });
  const pdf = await task.promise;
  let text = "";
  for (let page = 1; page <= pdf.numPages; page++)
    text += (await (await pdf.getPage(page)).getTextContent()).items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
  await task.destroy();
  expect(text).toContain("Original Contract Entity LLC");
  expect(text).toContain("Recorded license 123");
  expect(text).toContain("Recorded Recipient");
  expect(text).toContain("recorded legal wording");
  expect(text).not.toContain("Later Company");
  expect(text).not.toContain("Premium Remodel");
  expect(JSON.stringify(agreement)).toBe(frozen);
  const signed = { ...agreement, status: "signed" as const };
  expect(clientContractInvoice(signed, 0)?.depositCents).toBe(50000);
});

test("historical agreements keep legacy identifiers and invalid legal settings cannot be saved", () => {
  const settings = defaultLegalDocumentSettings(true);
  expect(
    legalDocumentSettingsSchema.safeParse({
      ...settings,
      invoice: { numberPrefix: "Bad\nPrefix" },
    }).success,
  ).toBe(false);
  expect(
    legalMsaTemplateSchema.safeParse({
      ...settings.msa,
      generalTerms: [{ style: "normal", text: "" }],
    }).success,
  ).toBe(false);
  expect(
    legalMsaTemplateSchema.safeParse({
      ...settings.msa,
      paymentSchedules: {
        ...settings.msa!.paymentSchedules,
        kitchen: [{ id: "one", milestone: "Incomplete", percent: 10 }],
      },
    }).success,
  ).toBe(false);
  expect(frozenMsaLegalTemplate({}).contractorName).toContain("Premium Living");
  expect(
    contractInvoiceNumber({ quoteNumber: "42" } as never, "999", "id"),
  ).toBe("INV-999");
});
