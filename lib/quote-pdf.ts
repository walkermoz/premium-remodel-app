import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import type { Quote, QuotePhoto, ScopeItem } from "./types";
import { appearsOnCustomerQuote } from "./customer-quote-scope";
import { isActiveScopeItem } from "./scope-archive";
import { scopeTotal } from "./project-finances";
import { resolveQuotePriceDisplay } from "./quote-price-display";
import {
  customerQuoteSectionName,
  UNGROUPED_SCOPE_PROJECT_ID,
} from "./scope-projects";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const LEFT = 44;
const RIGHT = 568;
const CONTENT_WIDTH = RIGHT - LEFT;

const colors = {
  blue: rgb(0.18, 0.53, 0.78),
  navy: rgb(0.19, 0.21, 0.24),
  muted: rgb(0.42, 0.48, 0.56),
  pale: rgb(0.92, 0.95, 0.96),
  stripe: rgb(0.97, 0.98, 0.98),
  line: rgb(0.72, 0.8, 0.85),
  white: rgb(1, 1, 1),
};

export const changeOrderTerms =
  "Work outside the defined scope must be approved in writing before execution, with cost and schedule impacts documented.";
export const paymentTerms =
  "This quote is an estimate of the services described above, not an invoice. Payment will be collected prior to scheduling of services.";

export function quotePaymentTerms(
  quote: Pick<Quote, "quoteAcceptance">,
  configured?: string,
) {
  // Existing signatures accepted the original wording; never change their
  // displayed contract when the business edits its defaults later.
  return quote.quoteAcceptance
    ? (quote.quoteAcceptance.paymentTerms ?? paymentTerms)
    : (configured ?? paymentTerms);
}

export function quotePaymentTermsError(
  reviewedTerms: string | undefined,
  currentTerms: string,
) {
  // Older open clients did not submit terms because they displayed the single
  // original policy. They may accept only that same policy until refreshed.
  return (reviewedTerms ?? paymentTerms) === currentTerms
    ? null
    : "The quote payment terms changed. Refresh and review the updated terms before signing.";
}

function safeText(value: unknown) {
  return String(value ?? "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, "");
}

function drawTop(
  page: PDFPage,
  text: string,
  x: number,
  top: number,
  font: PDFFont,
  size: number,
  color = colors.navy,
) {
  page.drawText(safeText(text), {
    x,
    y: PAGE_HEIGHT - top - size,
    font,
    size,
    color,
  });
}

function drawRight(
  page: PDFPage,
  text: string,
  right: number,
  top: number,
  font: PDFFont,
  size: number,
  color = colors.navy,
) {
  const normalized = safeText(text);
  drawTop(
    page,
    normalized,
    right - font.widthOfTextAtSize(normalized, size),
    top,
    font,
    size,
    color,
  );
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of safeText(text).split(/\r?\n/)) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawParagraph(
  page: PDFPage,
  text: string,
  top: number,
  font: PDFFont,
  size = 8.4,
  lineHeight = 12,
  maxWidth = CONTENT_WIDTH,
) {
  const lines = wrap(text, font, size, maxWidth);
  lines.forEach((line, index) =>
    drawTop(page, line, LEFT, top + index * lineHeight, font, size),
  );
  return top + lines.length * lineHeight;
}

type QuotePdfBusiness = {
  name: string;
  website: string;
  phone: string;
  regional?: { locale: string; currency: string; timezone: string };
};

function money(value: number, business: QuotePdfBusiness) {
  return new Intl.NumberFormat(business.regional?.locale || "en-US", {
    style: "currency",
    currency: business.regional?.currency || "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function displayDate(
  value: string | undefined,
  fallback: string,
  business: QuotePdfBusiness,
) {
  const raw = value || fallback.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return safeText(raw);
  return new Intl.DateTimeFormat(business.regional?.locale || "en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(
    new Date(
      Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
    ),
  );
}

function addressLines(address: string) {
  const pieces = safeText(address)
    .split(",")
    .map((piece) => piece.trim())
    .filter(Boolean);
  if (pieces.length <= 1) return [safeText(address)];
  return [pieces[0], pieces.slice(1).join(", ")];
}

function fitSize(
  text: string,
  font: PDFFont,
  preferred: number,
  width: number,
) {
  let size = preferred;
  while (size > 11 && font.widthOfTextAtSize(text, size) > width) size -= 0.5;
  return size;
}

function drawFooter(
  page: PDFPage,
  regular: PDFFont,
  quote: Quote,
  pageNumber: number,
  pageCount: number,
  business: QuotePdfBusiness,
) {
  page.drawLine({
    start: { x: 42, y: 44 },
    end: { x: 570, y: 44 },
    thickness: 0.45,
    color: colors.line,
  });
  const contact = [
    business.website ? new URL(business.website).host : "",
    quote.preparedBy || business.name,
    quote.preparedByPhone || business.phone,
  ]
    .filter(Boolean)
    .join("  |  ");
  drawTop(page, contact, 42, 756, regular, 7, colors.muted);
  drawRight(
    page,
    `Page ${pageNumber}${pageCount > 1 ? ` of ${pageCount}` : ""}`,
    570,
    756,
    regular,
    7,
    colors.muted,
  );
}

function drawTableHeader(
  page: PDFPage,
  bold: PDFFont,
  top: number,
  showLineItemPrices: boolean,
) {
  page.drawRectangle({
    x: LEFT,
    y: PAGE_HEIGHT - top - 28,
    width: CONTENT_WIDTH,
    height: 28,
    color: colors.pale,
  });
  drawTop(page, "SCOPE OF WORK", 54, top + 9, bold, 8);
  if (showLineItemPrices) drawRight(page, "LINE TOTAL", 558, top + 9, bold, 8);
}

function quoteSectionKey(item: ScopeItem) {
  return item.sectionId?.trim()
    ? `id:${item.sectionId.trim()}`
    : item.sectionName?.trim()
      ? `name:${item.sectionName.trim().toLowerCase()}`
      : "ungrouped";
}

export function drawQuotePdfAcceptance(
  page: PDFPage,
  cursor: number,
  acceptance: Pick<
    NonNullable<Quote["quoteAcceptance"]>,
    "signedName" | "signedAt" | "signatureMethod" | "signatureStrokes"
  >,
  regular: PDFFont,
  regional?: { locale?: string; timezone?: string },
) {
  drawTop(page, "Signature", LEFT, cursor, regular, 8);
  drawTop(page, "Print name", 280, cursor, regular, 8);
  const signatureLeft = LEFT + 4;
  const signatureBottom = PAGE_HEIGHT - cursor - 55;
  if (acceptance.signatureMethod === "typed")
    drawTop(
      page,
      acceptance.signedName,
      signatureLeft,
      cursor + 23,
      regular,
      Math.min(
        17,
        190 /
          Math.max(
            regular.widthOfTextAtSize(safeText(acceptance.signedName), 1),
            1,
          ),
      ),
    );
  else
    for (const stroke of acceptance.signatureStrokes) {
      for (let index = 1; index < stroke.length; index++) {
        page.drawLine({
          start: {
            x: signatureLeft + stroke[index - 1][0] * 195,
            y: signatureBottom + (1 - stroke[index - 1][1]) * 40,
          },
          end: {
            x: signatureLeft + stroke[index][0] * 195,
            y: signatureBottom + (1 - stroke[index][1]) * 40,
          },
          thickness: 1.4,
          color: colors.navy,
        });
      }
    }
  drawTop(
    page,
    acceptance.signedName,
    280,
    cursor + 22,
    regular,
    Math.min(
      9,
      (RIGHT - 284) /
        Math.max(
          regular.widthOfTextAtSize(safeText(acceptance.signedName), 1),
          1,
        ),
    ),
  );
  drawTop(
    page,
    `Date: ${new Intl.DateTimeFormat(regional?.locale || "en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: regional?.timezone || "America/New_York",
    }).format(new Date(acceptance.signedAt))}`,
    LEFT,
    cursor + 58,
    regular,
    8,
  );
}

function drawUnsignedQuotePdfAcceptance(
  page: PDFPage,
  cursor: number,
  regular: PDFFont,
) {
  for (const [label, x, right, top] of [
    ["Print Name", LEFT, 380, cursor],
    ["Date", 410, RIGHT, cursor],
    ["Sign Name", LEFT, RIGHT, cursor + 38],
  ] as const) {
    drawTop(page, label, x, top, regular, 8);
    page.drawLine({
      start: { x, y: PAGE_HEIGHT - top - 24 },
      end: { x: right, y: PAGE_HEIGHT - top - 24 },
      thickness: 0.6,
      color: colors.navy,
    });
  }
}

export async function buildQuotePdf(
  quote: Quote,
  scope: ScopeItem[],
  logoBytes: Uint8Array | null,
  photos: (QuotePhoto & { bytes: Uint8Array })[],
  business: QuotePdfBusiness,
  display: { showLineItemPrices?: boolean; paymentTerms?: string } = {},
) {
  const priceDisplay = resolveQuotePriceDisplay(
    quote,
    display.showLineItemPrices !== false,
  );
  const showLineItemPrices = priceDisplay === "itemized";
  const showSectionPrices = priceDisplay !== "total";
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = logoBytes ? await pdf.embedPng(logoBytes) : null;
  const items = scope
    .filter((item) => item.projectId === quote.id && isActiveScopeItem(item))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      if (a.item.position !== undefined && b.item.position !== undefined)
        return a.item.position - b.item.position || a.index - b.index;
      if (a.item.position !== undefined) return -1;
      if (b.item.position !== undefined) return 1;
      return a.index - b.index;
    })
    .map(({ item }) => item);
  const total = scopeTotal(items);
  const customerItems = items.filter(appearsOnCustomerQuote);
  const sectionTotals = new Map<string, { name: string; total: number }>();
  for (const item of items) {
    const key = quoteSectionKey(item);
    const current = sectionTotals.get(key);
    sectionTotals.set(key, {
      name: customerQuoteSectionName(item.sectionName),
      total: (current?.total || 0) + item.estimate,
    });
  }

  const pages: PDFPage[] = [];
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);

  page.drawText(
    safeText(`${business.name.toUpperCase()}  |  QUOTE`).slice(0, 52),
    {
      x: 414,
      y: PAGE_HEIGHT - 26.6,
      font: bold,
      size: 6.8,
      color: colors.muted,
    },
  );
  if (logo) page.drawImage(logo, { x: 176, y: 685, width: 261, height: 74 });
  else
    drawTop(
      page,
      business.name,
      176,
      57,
      bold,
      fitSize(business.name, bold, 22, 261),
    );

  const heading = safeText(quote.name).toUpperCase();
  const headingSize = fitSize(heading, bold, 17, CONTENT_WIDTH);
  drawTop(page, heading, LEFT, 117, bold, headingSize);
  const meta = [
    `Quote #${quote.quoteNumber || quote.id.slice(0, 8).toUpperCase()}`,
    `Revised ${displayDate(quote.revisedDate, quote.updatedAt, business)}`,
  ]
    .filter(Boolean)
    .join("  |  ");
  drawTop(page, meta, LEFT, 142, regular, 8.2, colors.muted);

  page.drawRectangle({
    x: LEFT,
    y: PAGE_HEIGHT - 241,
    width: CONTENT_WIDTH,
    height: 77,
    color: colors.pale,
    borderColor: colors.line,
    borderWidth: 0.45,
  });
  page.drawLine({
    start: { x: 306, y: PAGE_HEIGHT - 241 },
    end: { x: 306, y: PAGE_HEIGHT - 164 },
    thickness: 0.45,
    color: colors.line,
  });
  drawTop(page, "PREPARED FOR", 54, 173.5, regular, 7, colors.muted);
  drawTop(page, quote.client || "Client", 54, 187, regular, 10);
  if (quote.clientPhone)
    drawTop(page, quote.clientPhone, 54, 204, regular, 8.5);
  drawTop(
    page,
    `Prepared by ${quote.preparedBy || business.name}`,
    54,
    225.5,
    regular,
    8,
    colors.muted,
  );
  drawTop(page, "PROJECT ADDRESS", 318, 173.5, regular, 7, colors.muted);
  addressLines(quote.address)
    .slice(0, 2)
    .forEach((line, index) =>
      drawTop(page, line, 318, 188 + index * 15, regular, 9),
    );

  page.drawRectangle({
    x: LEFT,
    y: PAGE_HEIGHT - 287,
    width: CONTENT_WIDTH,
    height: 33,
    color: colors.blue,
  });
  const totalTextY = (size: number) =>
    PAGE_HEIGHT -
    287 +
    (33 - bold.heightAtSize(size, { descender: false })) / 2;
  page.drawText("TOTAL PROJECT INVESTMENT", {
    x: 54,
    y: totalTextY(9.5),
    font: bold,
    size: 9.5,
    color: colors.white,
  });
  const totalText = money(total, business);
  page.drawText(totalText, {
    x: 558 - bold.widthOfTextAtSize(totalText, 17),
    y: totalTextY(17),
    font: bold,
    size: 17,
    color: colors.white,
  });

  let tableTop = 301;
  drawTableHeader(page, bold, tableTop, showLineItemPrices);
  let rowTop = tableTop + 28;
  const rowBottomLimit = 572;
  let itemIndex = 0;
  let lastSectionKey = "";

  while (itemIndex < customerItems.length) {
    const item = customerItems[itemIndex];
    const sectionKey = quoteSectionKey(item);
    const section = sectionTotals.get(sectionKey);
    let needsSectionHeader =
      item.sectionId !== UNGROUPED_SCOPE_PROJECT_ID &&
      sectionKey !== lastSectionKey &&
      Boolean(section?.name);
    const textWidth = showLineItemPrices ? 390 : CONTENT_WIDTH - 20;
    const titleLines = wrap(item.title, bold, 9, textWidth);
    const allDetailLines = item.details
      ? wrap(item.details, regular, 8, textWidth)
      : [];
    const detailLines = allDetailLines.slice(0, 8);
    if (allDetailLines.length > detailLines.length)
      detailLines[detailLines.length - 1] =
        "Additional details are saved in the workspace.";
    const rowHeight = Math.max(
      32,
      20 +
        titleLines.length * 12 +
        (detailLines.length ? 4 + detailLines.length * 11 : 0),
    );
    if (rowTop + rowHeight + (needsSectionHeader ? 21 : 0) > rowBottomLimit) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);
      drawTop(page, `${heading} - SCOPE CONTINUED`, LEFT, 44, bold, 13);
      drawTop(page, meta, LEFT, 65, regular, 7.5, colors.muted);
      tableTop = 92;
      drawTableHeader(page, bold, tableTop, showLineItemPrices);
      rowTop = tableTop + 28;
      needsSectionHeader =
        item.sectionId !== UNGROUPED_SCOPE_PROJECT_ID && Boolean(section?.name);
    }
    if (needsSectionHeader && section) {
      page.drawRectangle({
        x: LEFT,
        y: PAGE_HEIGHT - rowTop - 21,
        width: CONTENT_WIDTH,
        height: 21,
        color: colors.pale,
      });
      drawTop(
        page,
        section.name.toUpperCase(),
        54,
        rowTop + 5,
        bold,
        8,
        colors.blue,
      );
      if (showSectionPrices)
        drawRight(
          page,
          `SECTION TOTAL  ${money(section.total, business)}`,
          558,
          rowTop + 5,
          bold,
          8,
          colors.blue,
        );
      rowTop += 21;
    }
    if (itemIndex % 2 === 1)
      page.drawRectangle({
        x: LEFT,
        y: PAGE_HEIGHT - rowTop - rowHeight,
        width: CONTENT_WIDTH,
        height: rowHeight,
        color: colors.stripe,
      });
    titleLines.forEach((line, index) =>
      drawTop(page, line, 54, rowTop + 10 + index * 12, bold, 9),
    );
    detailLines.forEach((line, index) =>
      drawTop(
        page,
        line,
        54,
        rowTop + 14 + titleLines.length * 12 + index * 11,
        regular,
        8,
        colors.muted,
      ),
    );
    if (showLineItemPrices)
      drawRight(
        page,
        money(item.estimate, business),
        558,
        rowTop + 10,
        regular,
        9,
      );
    page.drawLine({
      start: { x: LEFT, y: PAGE_HEIGHT - rowTop - rowHeight },
      end: { x: RIGHT, y: PAGE_HEIGHT - rowTop - rowHeight },
      thickness: 0.35,
      color: colors.line,
    });
    rowTop += rowHeight;
    lastSectionKey = sectionKey;
    itemIndex++;
  }

  let notesTop = rowTop + 20;
  if (notesTop > 600) {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    notesTop = 54;
  }
  drawTop(page, "Notes", LEFT, notesTop, bold, 11.5, colors.blue);
  let cursor = notesTop + 22;
  if (quote.quoteNotes) {
    cursor = drawParagraph(page, quote.quoteNotes, cursor, regular);
    cursor += 6;
  }
  cursor = drawParagraph(page, changeOrderTerms, cursor, regular);
  cursor += 12;
  for (const line of wrap(
    quotePaymentTerms(quote, display.paymentTerms),
    regular,
    8.4,
    450,
  )) {
    if (cursor + 12 > 714) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);
      cursor = 54;
    }
    drawTop(page, line, LEFT, cursor, regular, 8.4);
    cursor += 12;
  }
  cursor += 12;
  if (cursor > 650) {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    cursor = 54;
  }
  drawTop(page, "CUSTOMER ACCEPTANCE", LEFT, cursor, bold, 7, colors.muted);
  cursor += 18;
  pdf.setKeywords([
    `servicebuddy_acceptance_v1=${pages.indexOf(page)},${PAGE_HEIGHT - cursor - 8}`,
  ]);
  const acceptance = quote.quoteAcceptance;
  if (acceptance) {
    drawQuotePdfAcceptance(
      page,
      cursor,
      acceptance,
      regular,
      business.regional,
    );
  } else {
    drawUnsignedQuotePdfAcceptance(page, cursor, regular);
  }

  for (let index = 0; index < photos.length; index++) {
    if (index % 2 === 0) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);
      drawTop(page, "QUOTE PHOTOS", LEFT, 44, bold, 13, colors.blue);
      drawTop(page, meta, LEFT, 65, regular, 7.5, colors.muted);
    }
    const photo = photos[index];
    const top = index % 2 === 0 ? 96 : 410;
    const label =
      photo.kind === "before"
        ? "BEFORE"
        : photo.kind === "concept"
          ? "AI CONCEPT - VISUAL EXAMPLE"
          : "EXAMPLE PHOTO";
    drawTop(page, label, LEFT, top, bold, 8, colors.blue);
    const image = await pdf.embedJpg(photo.bytes);
    const dimensions = image.scaleToFit(CONTENT_WIDTH, 250);
    page.drawImage(image, {
      x: LEFT + (CONTENT_WIDTH - dimensions.width) / 2,
      y: PAGE_HEIGHT - top - 18 - dimensions.height,
      width: dimensions.width,
      height: dimensions.height,
    });
    const caption = photo.caption;
    if (caption)
      wrap(caption, regular, 8, CONTENT_WIDTH)
        .slice(0, 2)
        .forEach((line, lineIndex) =>
          drawTop(
            page,
            line,
            LEFT,
            top + 273 + lineIndex * 10,
            regular,
            8,
            colors.muted,
          ),
        );
    if (photo.kind === "concept")
      drawTop(
        page,
        "Illustrative only. Final scope and materials are defined in the quote.",
        LEFT,
        top + 298,
        regular,
        7.5,
        colors.muted,
      );
  }

  pages.forEach((current, index) =>
    drawFooter(current, regular, quote, index + 1, pages.length, business),
  );

  pdf.setTitle(`${business.name} - ${quote.client || quote.name} - Quote`);
  pdf.setAuthor(business.name);
  pdf.setSubject(heading);
  pdf.setCreator(business.name);
  pdf.setProducer(business.name);
  return pdf.save({ useObjectStreams: false });
}

export function quotePdfFileName(quote: Quote, businessName: string) {
  const client = safeText(quote.client || quote.name)
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  const number = safeText(quote.quoteNumber || quote.id.slice(0, 8))
    .replace(/[^a-zA-Z0-9-]+/g, "")
    .trim();
  return `${safeText(businessName).replace(/["\\/]/g, "")} - ${client || "Client"} - Quote ${number || "Draft"}.pdf`;
}
