import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import {
  buildQuotePdf,
  quotePdfFileName,
  quotePaymentTerms,
  quotePaymentTermsError,
  paymentTerms,
} from "../lib/quote-pdf";
import { UNGROUPED_SCOPE_PROJECT_ID } from "../lib/scope-projects";
import type { Quote, ScopeItem } from "../lib/types";
import { fillQuotePdfAcceptance } from "../lib/quote-pdf-acceptance";

const timestamp = "2026-09-28T14:44:39.000Z";
const quote: Quote = {
  id: "12900000-0000-4000-8000-000000000129",
  createdAt: timestamp,
  updatedAt: timestamp,
  name: "Primary Bath Shower / Bath Remodel",
  address: "1207 Patterson Grove Rd, Apex, NC 27502",
  client: "Jeremey Ulrey",
  clientEmail: "",
  clientPhone: "(602) 628-1323",
  startDate: "",
  endDate: "",
  status: "Sent",
  description: "Primary bath shower / bath remodel",
  category: "Bathroom",
  cover: "",
  quoteNumber: "129",
  revisedDate: "2026-09-28",
  preparedBy: "Matthew Magner",
  preparedByPhone: "(919) 413-9782",
  quoteNotes:
    "This quote includes labor only. Tile installation includes the additional $500.",
};
const premiumBusiness = {
  name: "Premium Remodel",
  website: "https://premiumremodel.com",
  phone: "(919) 454-4012",
};

for (const legacy of [false, true])
  for (const method of ["typed", "drawn"] as const)
    test(`quote acceptance fills the original page (${legacy ? "older frozen PDF" : "current PDF"}, ${method})`, async ({}, testInfo) => {
      const testQuote = {
        ...quote,
        name: "TEST ONLY - quote acceptance preview",
        client: "TEST Customer With A Very Long Printed Name",
        clientPhone: "",
        preparedBy: "TEST Company Representative",
        preparedByPhone: "",
        address: "TEST ONLY - no construction site",
        quoteNotes:
          "TEST ONLY: software verification. No real services, payment, or legal acceptance are authorized.",
      };
      const unsigned = await buildQuotePdf(
        testQuote,
        [scopeItem(0)],
        null,
        [],
        premiumBusiness,
      );
      const source = await PDFDocument.load(unsigned);
      if (legacy) source.setKeywords([]);
      const frozen = legacy ? await source.save() : unsigned;
      const original = Buffer.from(frozen);
      const bytes = await fillQuotePdfAcceptance(frozen, {
        signedName: testQuote.client,
        signatureMethod: method,
        signatureStrokes:
          method === "typed"
            ? []
            : [
                [
                  [0.1, 0.8],
                  [0.3, 0.1],
                  [0.5, 0.8],
                  [0.8, 0.2],
                ],
              ],
        signedAt: "2026-11-29T01:02:03Z",
      });
      const signed = await PDFDocument.load(bytes);
      expect(signed.getPageCount()).toBe(source.getPageCount());
      expect(Buffer.from(frozen).equals(original)).toBe(true);
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const task = getDocument({ data: new Uint8Array(bytes) });
      const parsed = await task.promise;
      const page = await parsed.getPage(1);
      const text = await page.getTextContent();
      const names = text.items.filter(
        (item): item is typeof item & { str: string; transform: number[] } =>
          "str" in item && item.str === testQuote.client,
      );
      if (method === "typed") {
        const signatureText = names.find(
          (item) => item.transform[4] === 48,
        ) as (typeof names)[number] & { width: number };
        expect(signatureText).toBeTruthy();
        expect(signatureText.width).toBeLessThanOrEqual(195.1);
      }
      expect(names.some((item) => item.transform[4] === 280)).toBe(true);
      expect(
        text.items.some(
          (item) => "str" in item && item.str === "Date: November 28, 2026",
        ),
      ).toBe(true);
      await task.destroy();
      const { writeFile } = await import("node:fs/promises");
      await writeFile(testInfo.outputPath("accepted-quote.pdf"), bytes);
    });

function scopeItem(index: number): ScopeItem {
  return {
    id: `12900000-0000-4000-8${String(index).padStart(3, "0")}-000000000129`,
    createdAt: timestamp,
    updatedAt: timestamp,
    projectId: quote.id,
    position: index,
    title: `Scope item ${index + 1}`,
    quantity: 1,
    unit: "job",
    estimate: 1000 + index,
    subCost: 0,
    materialCost: 0,
    contractorId: "",
    status: "To do",
  };
}

test("quote payment terms use company defaults and preserve accepted wording", async () => {
  const customTerms =
    "Payment is due after each agreed milestone. Contact our office for details.";
  const bytes = await buildQuotePdf(
    quote,
    [scopeItem(0)],
    null,
    [],
    premiumBusiness,
    { paymentTerms: customTerms },
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({ data: new Uint8Array(bytes) }).promise;
  const text = (await (await document.getPage(1)).getTextContent()).items
    .flatMap((item) => ("str" in item ? [item.str] : []))
    .join(" ");
  expect(text).toContain(customTerms);
  expect(text).not.toContain("Payment will be collected prior to scheduling");
  expect(quotePaymentTerms({}, "")).toBe("");
  const acceptance = {
    signedName: "Customer",
    signedAt: timestamp,
    signatureStrokes: [],
    linkId: quote.id,
    quoteUpdatedAt: timestamp,
    quoteSnapshotSha256: "0".repeat(64),
    agreementText: "I accept",
  };
  expect(quotePaymentTerms({ quoteAcceptance: acceptance }, customTerms)).toBe(
    paymentTerms,
  );
  expect(
    quotePaymentTerms(
      {
        quoteAcceptance: {
          ...acceptance,
          paymentTerms: "Previously accepted wording",
        },
      },
      customTerms,
    ),
  ).toBe("Previously accepted wording");
});

test("an open signing view must review changed payment terms before submission", () => {
  const reviewed = "Deposit due after signing.";
  const changed = "Payment due after each milestone.";
  expect(quotePaymentTermsError(reviewed, reviewed)).toBeNull();
  expect(quotePaymentTermsError(reviewed, changed)).toBe(
    "The quote payment terms changed. Refresh and review the updated terms before signing.",
  );
  expect(quotePaymentTermsError(undefined, changed)).toContain(
    "Refresh and review",
  );
  expect(quotePaymentTermsError(undefined, paymentTerms)).toBeNull();
  expect(quotePaymentTermsError("", "")).toBeNull();
});

test("long configured payment terms paginate before the signature section", async () => {
  const terms =
    "Payment milestone details are confirmed with the customer. ".repeat(80);
  const bytes = await buildQuotePdf(
    quote,
    [scopeItem(0)],
    null,
    [],
    premiumBusiness,
    { paymentTerms: terms },
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({ data: new Uint8Array(bytes) }).promise;
  expect(document.numPages).toBeGreaterThan(1);
  for (let number = 1; number <= document.numPages; number++) {
    const content = await (await document.getPage(number)).getTextContent();
    for (const item of content.items) {
      if ("str" in item && item.str.includes("Payment milestone"))
        expect(item.transform[5]).toBeGreaterThan(65);
    }
  }
  const last = await (
    await document.getPage(document.numPages)
  ).getTextContent();
  expect(
    last.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "),
  ).toContain("CUSTOMER ACCEPTANCE");
});

test("archived scope is excluded from the customer PDF and its price total", async () => {
  const bytes = await buildQuotePdf(
    quote,
    [
      { ...scopeItem(0), title: "Included cabinetry", estimate: 1200 },
      {
        ...scopeItem(1),
        title: "Archived optional shelving",
        estimate: 9000,
        archived: true,
      },
    ],
    null,
    [],
    premiumBusiness,
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes) });
  const parsed = await task.promise;
  const lines: string[] = [];
  for (let number = 1; number <= parsed.numPages; number++) {
    const page = await parsed.getPage(number);
    const content = await page.getTextContent();
    lines.push(
      ...content.items.flatMap((item) => ("str" in item ? [item.str] : [])),
    );
  }
  const text = lines.join(" ");
  expect(text).toContain("Included cabinetry");
  expect(text).toContain("$1,200.00");
  expect(text).not.toContain("Archived optional shelving");
  expect(text).not.toContain("$9,000.00");
  expect(text).not.toContain("$10,200.00");
  await task.destroy();
});

test("unsigned quote preview has printable acceptance lines and centers the total vertically", async ({}, testInfo) => {
  const previewQuote: Quote = {
    ...quote,
    name: "Kitchen Remodel",
    client: "Walker Mosakowski",
    clientPhone: "",
    address: "1214 Willowbrook Drive",
    quoteNumber: "151",
    revisedDate: "2026-11-29",
    preparedBy: "Walker Mosakowski",
    preparedByPhone: "",
    quoteNotes:
      "Preliminary quote for review. Final scope and pricing to be confirmed.",
  };
  const bytes = await buildQuotePdf(
    previewQuote,
    [
      {
        ...scopeItem(0),
        estimate: 100,
        title: "Kitchen planning allowance",
        details:
          "Preliminary allowance for kitchen layout and finish planning. Final scope and pricing to be confirmed.",
      },
    ],
    await readFile(path.join(process.cwd(), "public", "images", "logo.png")),
    [],
    premiumBusiness,
    { showLineItemPrices: false },
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes) });
  const parsed = await task.promise;
  const items = (await (await parsed.getPage(1)).getTextContent()).items.filter(
    (
      item,
    ): item is typeof item & {
      str: string;
      transform: number[];
      width: number;
      height: number;
    } => "str" in item,
  );
  const printName = items.find((item) => item.str === "Print Name")!;
  const date = items.find((item) => item.str === "Date")!;
  const signName = items.find((item) => item.str === "Sign Name")!;
  expect(printName).toBeTruthy();
  expect(date).toBeTruthy();
  expect(signName).toBeTruthy();
  expect(printName.transform[5]).toBe(date.transform[5]);
  expect(date.transform[4]).toBeGreaterThan(printName.transform[4]);
  expect(signName.transform[5]).toBeLessThan(printName.transform[5]);
  for (const hint of [
    "Signature will appear here",
    "Printed name will appear here",
    "Date: Filled automatically when signed",
  ])
    expect(items.some((item) => item.str === hint)).toBe(false);
  const amount = items.find((item) => item.str === "$100.00")!;
  const label = items.find((item) => item.str === "TOTAL PROJECT INVESTMENT")!;
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const barCenter = 792 - 287 + 33 / 2;
  for (const item of [amount, label])
    expect(
      item.transform[5] +
        font.heightAtSize(item.height, { descender: false }) / 2,
    ).toBeCloseTo(barCenter, 2);
  expect(amount.transform[4] + amount.width).toBeCloseTo(558, 2);
  expect(parsed.numPages).toBe(1);
  await task.destroy();
  const { writeFile } = await import("node:fs/promises");
  await writeFile(testInfo.outputPath("quote-preview.pdf"), bytes);
});

test("quote PDF is a valid letter document with stable metadata and filename", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const bytes = await buildQuotePdf(
    quote,
    Array.from({ length: 10 }, (_, index) => scopeItem(index)),
    logo,
    [],
    premiumBusiness,
  );
  expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
  const document = await PDFDocument.load(bytes);
  expect(document.getPageCount()).toBe(2);
  expect(document.getTitle()).toBe("Premium Remodel - Jeremey Ulrey - Quote");
  expect(document.getSubject()).toBe("PRIMARY BATH SHOWER / BATH REMODEL");
  for (const page of document.getPages())
    expect(page.getSize()).toEqual({ width: 612, height: 792 });
  expect(quotePdfFileName(quote, premiumBusiness.name)).toBe(
    "Premium Remodel - Jeremey Ulrey - Quote 129.pdf",
  );
});

test("long scopes continue onto additional pages", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const bytes = await buildQuotePdf(
    quote,
    Array.from({ length: 28 }, (_, index) => scopeItem(index)),
    logo,
    [],
    premiumBusiness,
  );
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
});

test("selected before and concept photos are included on a labeled quote page", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const image = await sharp({
    create: { width: 320, height: 240, channels: 3, background: "#86a6b8" },
  })
    .jpeg()
    .toBuffer();
  const bytes = await buildQuotePdf(
    quote,
    [scopeItem(0)],
    logo,
    [
      {
        attachmentId: crypto.randomUUID(),
        kind: "before",
        caption: "Existing bath",
        bytes: image,
      },
      {
        attachmentId: crypto.randomUUID(),
        kind: "concept",
        caption: "Warm spa concept",
        bytes: image,
      },
    ],
    premiumBusiness,
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({ data: bytes }).promise;
  expect(document.numPages).toBe(2);
  const page = await document.getPage(2);
  const content = await page.getTextContent();
  const text = content.items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ");
  expect(text).toContain("QUOTE PHOTOS");
  expect(text).toContain("BEFORE");
  expect(text).toContain("Existing bath");
  expect(text).toContain("AI CONCEPT - VISUAL EXAMPLE");
  expect(text).toContain("Warm spa concept");
});

test("quote PDF omits placeholder and removed project headings but retains their work items", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const bytes = await buildQuotePdf(
    quote,
    [
      scopeItem(0),
      {
        ...scopeItem(1),
        sectionId: UNGROUPED_SCOPE_PROJECT_ID,
        sectionName: "",
      },
    ],
    logo,
    [],
    premiumBusiness,
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = getDocument({ data: bytes });
  const document = await loadingTask.promise;
  try {
    const page = await document.getPage(1);
    const text = (await page.getTextContent()).items
      .filter((item): item is typeof item & { str: string } => "str" in item)
      .map((item) => item.str)
      .join(" ");
    expect(text).not.toContain("PROJECT | PROJECT #1");
    expect(text).not.toContain("PROJECT #1");
    expect(text).toContain("Scope item 1");
    expect(text).toContain("Scope item 2");
    expect(text).not.toContain("PROJECT | SCOPE ITEMS");
  } finally {
    await loadingTask.destroy();
  }
});

test("quote PDF shows a custom scope heading without the project prefix", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const bytes = await buildQuotePdf(
    quote,
    [
      {
        ...scopeItem(0),
        sectionId: "kitchen",
        sectionName: "Kitchen phase",
      },
    ],
    logo,
    [],
    premiumBusiness,
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = getDocument({ data: bytes });
  const document = await loadingTask.promise;
  try {
    const page = await document.getPage(1);
    const text = (await page.getTextContent()).items
      .filter((item): item is typeof item & { str: string } => "str" in item)
      .map((item) => item.str)
      .join(" ");
    expect(text).toContain("KITCHEN PHASE");
    expect(text).not.toContain("PROJECT | KITCHEN PHASE");
  } finally {
    await loadingTask.destroy();
  }
});

test("internal price components count toward the PDF total without appearing as line items", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const bytes = await buildQuotePdf(
    quote,
    [
      scopeItem(0),
      {
        ...scopeItem(1),
        title: "General company overhead",
        estimate: 1700,
        customerVisible: false,
      },
    ],
    logo,
    [],
    premiumBusiness,
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = getDocument({ data: bytes });
  const document = await loadingTask.promise;
  try {
    const page = await document.getPage(1);
    const text = (await page.getTextContent()).items
      .filter((item): item is typeof item & { str: string } => "str" in item)
      .map((item) => item.str)
      .join(" ");
    expect(text).toContain("$2,700.00");
    expect(text).not.toContain("General company overhead");
  } finally {
    await loadingTask.destroy();
  }
});

test("scope-only quote PDFs omit individual and section price labels", async () => {
  const logo = await readFile(
    path.join(process.cwd(), "public", "images", "logo.png"),
  );
  const bytes = await buildQuotePdf(
    quote,
    [scopeItem(0)],
    logo,
    [],
    premiumBusiness,
    { showLineItemPrices: false },
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = getDocument({ data: bytes });
  const document = await loadingTask.promise;
  try {
    const page = await document.getPage(1);
    const text = (await page.getTextContent()).items
      .filter((item): item is typeof item & { str: string } => "str" in item)
      .map((item) => item.str)
      .join(" ");
    expect(text).toContain("TOTAL PROJECT INVESTMENT");
    expect(text).toContain("Scope item 1");
    expect(text).toContain("Notes");
    expect(text).not.toContain("Notes & payment");
    expect(text).not.toContain("LINE TOTAL");
    expect(text).not.toContain("SECTION TOTAL");
  } finally {
    await loadingTask.destroy();
  }
});
