import { expect, test } from "@playwright/test";
import { PDFDocument, PDFDict, PDFName } from "pdf-lib";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import {
  cancellationDeadline,
  easternDate,
  msaGeneralTerms,
  msaPaymentRows,
  prepareMsa,
  staffMsaInput,
} from "@/lib/msa-contract";
import { buildMsaPdf } from "@/lib/msa-pdf";
import { msaTermLayout } from "@/lib/msa-term-layout";
import {
  acceptedScopeSnapshot,
  defaultMsaContractTerms,
  defaultMsaPaymentSchedule,
} from "@/lib/msa-draft";
import { preparedMsaMatchesQuote } from "@/lib/msa-quote-match";
import type { Project, Quote, ScopeItem } from "@/lib/types";

const at = "2026-10-23T15:00:00.000Z";
const scope = [
  {
    section: "Bathroom",
    title: "Tile installation",
    details: "Floor and shower",
    amount: 4900,
  },
];
const base: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  createdAt: at,
  updatedAt: at,
  name: "Bathroom remodel",
  address: "100 Test Lane, Cary, NC 27513",
  client: "Taylor Customer",
  clientEmail: "taylor@example.com",
  clientPhone: "919-555-0101",
  contractPrice: 4900,
  quoteNumber: "135",
  quoteAcceptedAt: at,
  acceptedQuoteScope: scope,
  msaPaymentSchedule: defaultMsaPaymentSchedule({
    category: "Bathroom",
    name: "Bathroom remodel",
  }),
  msaPermitResponsibility: "Owner obtains and pays",
  startDate: "2026-11-02",
  endDate: "2026-11-20",
  status: "Planning",
  description: "Remodel the bathroom",
  category: "Bathroom",
  cover: "",
};
base.msaContractTerms = defaultMsaContractTerms(base, scope);
const strokes: Array<Array<[number, number]>> = [
  [
    [0.1, 0.2],
    [0.2, 0.3],
  ],
];

test("prepares a frozen MSA from the accepted quote and editable milestones", () => {
  const agreement = prepareMsa(
    base,
    [],
    {
      owner: "Taylor Customer",
      ownerEmail: "taylor@example.com",
      signerTitle: "Project manager",
      signatureStrokes: strokes,
    },
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
    at,
  );
  expect(agreement.status).toBe("prepared");
  expect(agreement.staffSignature.name).toBe("Alex Staff");
  expect(agreement.scope).toEqual(scope);
  expect(agreement.price).toBe(4900);
  expect(msaPaymentRows(agreement).map((step) => step.amount)).toEqual([
    2450, 1225, 735, 490,
  ]);
  expect(agreement.termsSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(msaGeneralTerms.length).toBeGreaterThan(100);
});

test("uses the edited representative name while retaining the authenticated staff account", () => {
  const staffId = "22222222-2222-4222-8222-222222222222";
  const agreement = prepareMsa(
    base,
    [],
    staffMsaInput.parse({
      owner: "Taylor Customer",
      ownerEmail: "taylor@example.com",
      signedName: "  Matthew Magner  ",
      signatureMethod: "typed",
      signatureStrokes: strokes,
    }),
    { id: staffId, name: "matt" },
    at,
  );
  expect(agreement.staffSignature.name).toBe("Matthew Magner");
  expect(agreement.staffSignature.signatureMethod).toBe("typed");
  expect(agreement.staffUserId).toBe(staffId);
});

test("rejects empty or oversized representative names", () => {
  const input = {
    owner: "Taylor Customer",
    ownerEmail: "taylor@example.com",
    signatureStrokes: strokes,
  };
  for (const signedName of ["", "  ", "A", "A".repeat(201)]) {
    expect(staffMsaInput.safeParse({ ...input, signedName }).success).toBe(
      false,
    );
  }
});

test("staff title is optional when preparing an MSA", () => {
  const agreement = prepareMsa(
    base,
    [],
    staffMsaInput.parse({
      owner: "Taylor Customer",
      ownerEmail: "taylor@example.com",
      signatureStrokes: strokes,
    }),
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
    at,
  );
  expect(agreement.staffSignature.title).toBe("");
});

test("refuses an agreement without a verified accepted quote", () => {
  expect(() =>
    prepareMsa(
      { ...base, acceptedQuoteScope: undefined },
      [],
      {
        owner: "Taylor Customer",
        ownerEmail: "taylor@example.com",
        signerTitle: "Project manager",
        signatureStrokes: strokes,
      },
      { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
      at,
    ),
  ).toThrow(/verified accepted quote/);
});

test("an unsigned quote can be pre-signed by staff only when its MSA matches the quote", () => {
  const item: ScopeItem = {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: base.id,
    createdAt: at,
    updatedAt: at,
    sectionName: "Bathroom",
    title: "Tile installation",
    details: "Floor and shower",
    quantity: 1,
    unit: "job",
    estimate: 4900,
    subCost: 0,
    contractorId: "",
    status: "To do",
  };
  const unsigned: Quote = {
    ...base,
    status: "Draft",
    quoteAcceptedAt: undefined,
    acceptedQuoteScope: undefined,
    contractPrice: undefined,
  };
  const prepared = prepareMsa(
    {
      ...unsigned,
      acceptedQuoteScope: acceptedScopeSnapshot([item], unsigned.category),
      contractPrice: item.estimate,
    },
    [item],
    {
      owner: unsigned.client,
      ownerEmail: unsigned.clientEmail!,
      signerTitle: "Project manager",
      signatureStrokes: strokes,
    },
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
    at,
    { allowUnsignedQuote: true },
  );
  expect(
    preparedMsaMatchesQuote({ ...unsigned, msaAgreement: prepared }, [item]),
  ).toBe(true);
  expect(
    preparedMsaMatchesQuote(
      {
        ...unsigned,
        msaAgreement: {
          ...prepared,
          status: "sent",
          sentAt: at,
          // JSON database round-trips do not preserve object key order.
          scope: prepared.scope.map((item) => ({
            title: item.title,
            amount: item.amount,
            details: item.details,
            section: item.section,
          })),
        },
      },
      [item],
    ),
  ).toBe(true);
  expect(
    preparedMsaMatchesQuote({ ...unsigned, msaAgreement: prepared }, [
      { ...item, estimate: 5100 },
    ]),
  ).toBe(false);
});

test("completed cancellation notice uses three conservative business days", () => {
  expect(easternDate("2026-10-23T03:00:00.000Z")).toBe("2026-10-22");
  expect(cancellationDeadline("2026-10-23")).toBe("2026-10-28");
  expect(cancellationDeadline("2026-11-25")).toBe("2026-12-01");
});

test("signed MSA PDF contains all exhibits and two cancellation notices", async () => {
  const prepared = prepareMsa(
    base,
    [],
    {
      owner: "Taylor Customer",
      ownerEmail: "taylor@example.com",
      signerTitle: "Project manager",
      signatureStrokes: strokes,
    },
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
    at,
  );
  const pdf = await buildMsaPdf({
    ...prepared,
    status: "signed",
    transactionDate: "2026-10-23",
    cancellationDeadline: "2026-10-28",
    customerSignature: {
      name: "Taylor Customer",
      signedAt: at,
      signatureStrokes: strokes,
    },
  });
  const parsed = await PDFDocument.load(pdf);
  expect(parsed.getPageCount()).toBeGreaterThan(4);
  const fonts = parsed.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) =>
      object instanceof PDFDict && object.get(PDFName.of("BaseFont"))
        ? [String(object.get(PDFName.of("BaseFont")))]
        : [],
    );
  expect(fonts).toEqual(
    expect.arrayContaining(["/Times-Roman", "/Times-Bold", "/Times-Italic"]),
  );
});

test("long editable payment rows paginate without losing terms or splitting the signature columns", async () => {
  const agreement = prepareMsa(
    base,
    [],
    {
      owner: "Taylor Customer",
      ownerEmail: "taylor@example.com",
      signatureMethod: "typed",
      signatureStrokes: [],
    },
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
    at,
  );
  const milestone = `PAYMENT_START ${Array.from({ length: 350 }, (_, i) => `detail${i}`).join(" ")} PAYMENT_END`;
  agreement.paymentSchedule = [
    { id: "deposit", percent: 50, milestone },
    { id: "final", percent: 50, milestone: "Final walkthrough" },
  ];
  agreement.owner = "Taylor Customer ".repeat(9).trim();
  agreement.staffSignature.title =
    "Project manager and customer services coordinator ".repeat(2).trim();
  agreement.staffSignature.signedAt = "2026-10-24T02:00:00Z";
  agreement.transactionDate = "2026-10-23";
  agreement.customerSignature = {
    name: "Taylor Customer",
    signedAt: "2026-10-24T02:00:00Z",
    signatureMethod: "typed",
    signatureStrokes: [],
  };
  const frozen = JSON.stringify(agreement);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(await buildMsaPdf(agreement)),
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts").replaceAll("\\", "/") +
      "/",
  });
  const pdf = await task.promise;
  let text = "",
    contractorPage = 0,
    ownerPage = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const items = (await (await pdf.getPage(i)).getTextContent()).items.filter(
      (item) => "str" in item,
    );
    text += items.map((item) => item.str).join(" ");
    for (const item of items) {
      if (!item.str.trim()) continue;
      expect(item.transform[4]).toBeGreaterThanOrEqual(53.5);
      expect(item.transform[4] + item.width).toBeLessThanOrEqual(558.5);
      if (item.str === "CONTRACTOR") contractorPage = i;
      if (item.str === "OWNER") ownerPage = i;
    }
  }
  const compact = text.replace(/\s+/g, "");
  expect(compact.match(/PAYMENT_START/g)).toHaveLength(2);
  expect(compact.match(/PAYMENT_END/g)).toHaveLength(2);
  expect(compact).toContain(milestone.replace(/\s+/g, ""));
  expect(contractorPage).toBeGreaterThan(0);
  expect(ownerPage).toBe(contractorPage);
  expect(text).not.toContain("October 24, 2026");
  expect(JSON.stringify(agreement)).toBe(frozen);
  await task.destroy();
});

test("MSA clause layout restores the reference numbering without changing frozen terms", () => {
  const frozen = JSON.parse(JSON.stringify(msaGeneralTerms));
  const blocks = msaTermLayout(frozen);
  expect(blocks.map(({ style, text }) => ({ style, text }))).toEqual(frozen);
  expect(blocks.filter((b) => b.kind === "article")).toHaveLength(24);
  expect(blocks.find((b) => b.text.startsWith("Survival."))?.label).toBe(
    "24.6",
  );
  expect(blocks.find((b) => b.text.startsWith("Payment Terms."))).toMatchObject(
    {
      kind: "clause",
      label: "4.3",
    },
  );
  expect(
    blocks.find((b) => b.text.startsWith("THE OWNER IS RESPONSIBLE"))?.label,
  ).toBeUndefined();
  expect(blocks.find((b) => b.text.startsWith("Taxes."))?.label).toBe("3.3");
  expect(
    blocks.find((b) => b.text.startsWith("Each Party shall indemnify"))?.label,
  ).toBeUndefined();
  expect(
    blocks.find((b) => b.text.startsWith("changes in the Work requested")),
  ).toMatchObject({
    kind: "list",
    label: "(a)",
  });
  expect(frozen).toEqual(msaGeneralTerms);
});

test("MSA PDF retains edited multiline terms and wraps long values inside the page", async () => {
  const prepared = prepareMsa(
    base,
    [],
    {
      owner: "Taylor Customer",
      ownerEmail: "taylor@example.com",
      signerTitle: "Project manager",
      signatureStrokes: strokes,
    },
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Staff" },
    at,
  );
  const longReference = `https://example.com/specifications/${"abcdef0123456789".repeat(24)}`;
  prepared.terms = {
    exclusions:
      "Excluded work: roofing.\nSecond exclusion: electrical panel replacement.",
    allowances:
      "Tile allowance: $1,234.56.\nSelection deadline: before demolition.",
    retainage: "Retainage: $250 until final walkthrough.",
    buildersRisk: "Owner maintains the agreed insurance coverage.",
    siteAccess: "Access after 8:30 AM.\nKeep the side gate closed.",
    plans: longReference,
  };
  const values = {
    ...Object.fromEntries(
      Object.entries(prepared.terms).map(([key, value]) => [
        `msa_${key.toLowerCase()}`,
        value,
      ]),
    ),
    msa_permits: "Premium Remodel obtains and pays",
    msa_payment_schedule:
      "33.33% — Deposit upon signing\n66.67% — After final walkthrough",
  };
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
          document: { kind: "premium_msa", agreement: prepared },
          values,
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
              name: "Taylor Customer",
              email: "taylor@example.com",
            },
          ],
        }),
        encoding: "utf8",
        timeout: 60_000,
      },
    ),
  );
  expect(revised.agreement.terms).toEqual(prepared.terms);
  expect(revised.agreement.permitResponsibility).toBe(values.msa_permits);
  expect(
    revised.agreement.paymentSchedule.map(
      (step: { percent: number }) => step.percent,
    ),
  ).toEqual([33.33, 66.67]);
  expect(
    msaPaymentRows(revised.agreement).reduce((sum, row) => sum + row.amount, 0),
  ).toBe(base.contractPrice);
  expect(revised.agreement.generalTerms).toEqual(msaGeneralTerms);
  Object.assign(prepared, revised.agreement);
  // Add signature evidence only to the local PDF fixture; no signing request is submitted.
  prepared.staffSignature = {
    ...prepared.staffSignature,
    name: "Alexandria Longname ".repeat(10).trim(),
    signatureMethod: "typed",
  };
  const frozen = JSON.parse(JSON.stringify(prepared));
  const bytes = await buildMsaPdf(frozen);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts").replaceAll("\\", "/") +
      "/",
  });
  const pdf = await task.promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const items = content.items.filter((item) => "str" in item);
    text += items.map((item) => item.str).join(" ") + "\n";
    for (const item of items) {
      if (!item.str.trim()) continue;
      expect(
        item.transform[4],
        `left margin on page ${i}`,
      ).toBeGreaterThanOrEqual(47.5);
      expect(
        item.transform[4] + item.width,
        `right margin: ${item.str}`,
      ).toBeLessThanOrEqual(564.5);
      if (/^\d+\.\d+$/.test(item.str)) {
        expect(item.height).toBeLessThanOrEqual(10.6);
        expect(item.transform[4]).toBeCloseTo(54, 1);
      }
    }
    // Article headings must have at least two body lines on the same page.
    const articles = items.filter((item) => /^ARTICLE \d+$/.test(item.str));
    for (const heading of articles)
      expect(
        items.filter(
          (item) =>
            item.transform[5] < heading.transform[5] && item.transform[5] > 56,
        ).length,
      ).toBeGreaterThanOrEqual(2);
  }
  const compact = text.replace(/\s+/g, "");
  for (const value of Object.values(prepared.terms))
    expect(compact).toContain(value.replace(/\s+/g, ""));
  expect(compact).toContain("ARTICLE24GENERALPROVISIONS");
  expect(compact).toContain("24.8IndependentCounsel.");
  expect(compact.match(/EXHIBITGNOTICEOFCANCELLATION/g)).toHaveLength(2);
  expect(text).toContain("PARTIES");
  expect(text).toContain("COMMERCIAL TERMS");
  expect(text).toContain("Total Scheduled Payments");
  expect(text).not.toContain("Pending electronic signature");
  expect(frozen).toEqual(prepared);
  await task.destroy();
});
