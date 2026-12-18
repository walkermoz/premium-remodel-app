import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { msaPaymentRows, easternDate } from "./msa-contract";
import { msaTermLayout } from "./msa-term-layout";
import { frozenMsaLegalTemplate } from "./legal-document-settings";
import type { MsaAgreement, MsaSignature } from "./types";

const W = 612,
  H = 792,
  L = 54,
  R = 558,
  TOP = 66,
  BOTTOM = 50;
const black = rgb(0, 0, 0),
  rule = rgb(0.72, 0.72, 0.72),
  shade = rgb(0.85, 0.85, 0.85);
const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    value,
  );
const clean = (value: string) =>
  value
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, "");
const date = (value?: string) =>
  value
    ? new Intl.DateTimeFormat("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`))
    : "____________________";
type Run = { text: string; font: PDFFont };
type Line = { runs: Run[]; width: number };
type Cell = { text: string; bold?: boolean; align?: "right"; span?: number };
type Row = { cells: Cell[]; shaded?: boolean };

/** Reference-contract typography and tables, populated from the frozen agreement. */
export async function buildMsaPdf(agreement: MsaAgreement) {
  const legal = frozenMsaLegalTemplate(agreement);
  const msaCompanyName = legal.contractorName,
    msaCompanyAddress = legal.address;
  const pdf = await PDFDocument.create();
  pdf.setTitle(
    agreement.legalTemplate
      ? `${msaCompanyName} - Master Services Agreement`
      : "Premium Remodel - Master Services Agreement",
  );
  const regular = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  let page: PDFPage = pdf.addPage([W, H]),
    y = H - TOP;
  const newPage = () => {
    page = pdf.addPage([W, H]);
    y = H - TOP;
  };
  const space = (height: number) => {
    if (y - height < BOTTOM) newPage();
  };
  // Standard-font drawText does not kern pairs: measure actual glyph advances.
  const width = (text: string, font: PDFFont, size: number) =>
    Array.from(text).reduce(
      (sum, char) => sum + font.widthOfTextAtSize(char, size),
      0,
    );
  function lines(runs: Run[], size: number, maxWidth: number): Line[] {
    const result: Line[] = [];
    let line: Line = { runs: [], width: 0 },
      pendingSpace = false;
    const flush = () => {
      result.push(line);
      line = { runs: [], width: 0 };
    };
    for (const run of runs)
      for (const token of clean(run.text).split(/(\s+)/)) {
        if (!token) continue;
        if (/^\s+$/.test(token)) {
          const breaks = token.match(/\n/g)?.length || 0;
          if (breaks) {
            for (let i = 0; i < breaks; i++) flush();
            pendingSpace = false;
          } else pendingSpace = true;
          continue;
        }
        const parts: string[] = [];
        let part = "";
        for (const char of token) {
          if (part && width(part + char, run.font, size) > maxWidth) {
            parts.push(part);
            part = "";
          }
          part += char;
        }
        if (part) parts.push(part);
        for (const part of parts) {
          let prefix = line.runs.length && pendingSpace ? " " : "";
          if (
            line.runs.length &&
            line.width + width(prefix + part, run.font, size) > maxWidth
          ) {
            flush();
            prefix = "";
          }
          const text = prefix + part;
          line.runs.push({ text, font: run.font });
          line.width += width(text, run.font, size);
          pendingSpace = false;
        }
      }
    if (line.runs.length || !result.length) result.push(line);
    return result;
  }
  function paint(line: Line, x: number, baseline: number, size: number) {
    for (const run of line.runs) {
      page.drawText(run.text, {
        x,
        y: baseline,
        size,
        font: run.font,
        color: black,
      });
      x += width(run.text, run.font, size);
    }
  }
  function write(
    value: string | Run[],
    options: {
      bold?: boolean;
      italic?: boolean;
      size?: number;
      x?: number;
      maxWidth?: number;
      align?: "center";
      before?: number;
      after?: number;
      keep?: boolean;
      label?: string;
      labelX?: number;
    } = {},
  ) {
    const size = options.size || 10.5,
      leading = size * 1.18;
    const x = options.x ?? L,
      maxWidth = options.maxWidth ?? R - x;
    const text =
      typeof value === "string"
        ? [
            {
              text: value,
              font: options.bold ? bold : options.italic ? italic : regular,
            },
          ]
        : value;
    const wrapped = lines(text, size, maxWidth),
      before = options.before || 0;
    space(
      before + Math.min(wrapped.length, 3) * leading + (options.keep ? 46 : 0),
    );
    y -= before;
    if (options.label)
      page.drawText(clean(options.label), {
        x: options.labelX ?? L,
        y,
        font: bold,
        size,
        color: black,
      });
    for (let i = 0; i < wrapped.length; i++) {
      if (wrapped.length - i === 2)
        space(leading * 2 + (options.keep ? 46 : 0));
      space(leading);
      paint(
        wrapped[i],
        options.align === "center" ? L + (R - L - wrapped[i].width) / 2 : x,
        y,
        size,
      );
      y -= leading;
    }
    y -= options.after ?? 8;
  }
  const heading = (text: string) =>
    write(text, { bold: true, before: 6, after: 7, keep: true });
  const exhibit = (letter: string, title: string) => {
    newPage();
    write(`EXHIBIT ${letter}`, {
      bold: true,
      size: 12,
      align: "center",
      after: 13,
      keep: true,
    });
    write(title, { bold: true, align: "center", after: 12, keep: true });
  };
  const clauseRuns = (text: string): Run[] => {
    const end = text.indexOf(". ");
    return end > 0 && end < 95
      ? [
          { text: text.slice(0, end + 1), font: bold },
          { text: text.slice(end + 1), font: regular },
        ]
      : [{ text, font: regular }];
  };
  function table(columns: number[], rows: Row[], header?: Row, size = 10.5) {
    const leading = size * 1.18,
      padding = 6;
    const rowHeight = (row: Row) => {
      let column = 0;
      return (
        Math.max(
          ...row.cells.map((cell) => {
            const cellWidth = columns
              .slice(column, column + (cell.span || 1))
              .reduce((sum, n) => sum + n, 0);
            column += cell.span || 1;
            return lines(
              [{ text: cell.text, font: cell.bold ? bold : regular }],
              size,
              cellWidth - padding * 2,
            ).length;
          }),
        ) *
          leading +
        padding * 2
      );
    };
    const draw = (row: Row, repeatHeader: boolean) => {
      let column = 0;
      const cells = row.cells.map((cell) => {
        const cellWidth = columns
          .slice(column, column + (cell.span || 1))
          .reduce((sum, n) => sum + n, 0);
        column += cell.span || 1;
        return {
          ...cell,
          cellWidth,
          lines: lines(
            [{ text: cell.text, font: cell.bold ? bold : regular }],
            size,
            cellWidth - 2 * padding,
          ),
        };
      });
      const count = Math.max(...cells.map((cell) => cell.lines.length)),
        height = count * leading + 2 * padding;
      if (height < H - TOP - BOTTOM && y - height < BOTTOM) {
        newPage();
        if (repeatHeader && header) draw(header, false);
      }
      let offset = 0;
      while (offset < count) {
        const available = Math.floor((y + 5 - BOTTOM - 2 * padding) / leading);
        if (available < Math.min(2, count - offset)) {
          newPage();
          if (repeatHeader && header) draw(header, false);
          continue;
        }
        const chunk = Math.min(count - offset, available),
          chunkHeight = chunk * leading + 2 * padding,
          top = y + 5;
        let x = L;
        for (const cell of cells) {
          page.drawRectangle({
            x,
            y: top - chunkHeight,
            width: cell.cellWidth,
            height: chunkHeight,
            color: row.shaded ? shade : rgb(1, 1, 1),
            borderColor: rule,
            borderWidth: 0.4,
          });
          const cellLines = cell.lines.slice(offset, offset + chunk);
          const center =
            offset === 0 && count <= chunk
              ? ((chunk - cellLines.length) * leading) / 2
              : 0;
          cellLines.forEach((line, index) =>
            paint(
              line,
              cell.align === "right"
                ? x + cell.cellWidth - padding - line.width
                : x + padding,
              top - padding - size - center - index * leading,
              size,
            ),
          );
          x += cell.cellWidth;
        }
        offset += chunk;
        y = top - chunkHeight - 5;
        if (offset < count) {
          newPage();
          if (repeatHeader && header) draw(header, false);
        }
      }
    };
    if (header) {
      space(
        rowHeight(header) + (rows[0] ? Math.min(rowHeight(rows[0]), 60) : 0),
      );
      draw(header, false);
    }
    rows.forEach((row, index) => {
      if (row.shaded && rows[index + 1])
        space(rowHeight(row) + Math.min(rowHeight(rows[index + 1]), 60));
      draw(row, true);
    });
    y -= 13;
  }

  const paymentRows = msaPaymentRows(agreement),
    deposit = paymentRows[0];
  write("MASTER SERVICES AGREEMENT", {
    bold: true,
    size: 13,
    align: "center",
    after: 13,
    keep: true,
  });
  write(
    `This Master Services Agreement (this Agreement) is made as of ${date(agreement.transactionDate)} (the Effective Date) between ${msaCompanyName}, ${legal.entityDescription} located at ${msaCompanyAddress} (the Contractor), and ${agreement.owner} (the Owner) (each a Party and collectively the Parties). This Agreement consists of this cover agreement and the attached Exhibits, including the General Terms and Conditions attached as Exhibit A, which together govern the work to be performed for the Owner's project (the Work). By signing, the Parties agree to this Agreement, including all attached Contract Documents.`,
    { after: 12 },
  );
  write(
    "The table below is a summary of the principal terms. The full, governing terms are stated in the Exhibits.",
    { keep: true },
  );
  const summary = (label: string, value: string, valueBold = false): Row => ({
    cells: [
      { text: label, bold: true },
      { text: value, bold: valueBold },
    ],
  });
  const band = (text: string): Row => ({
    shaded: true,
    cells: [{ text, bold: true }, { text: "" }],
  });
  table(
    [110, 334],
    [
      band("PARTIES"),
      summary(
        "Contractor",
        [msaCompanyName, legal.licenseLabel].filter(Boolean).join("\n"),
      ),
      summary(
        "Owner",
        [
          agreement.owner,
          agreement.address,
          agreement.ownerPhone,
          agreement.ownerEmail,
        ]
          .filter(Boolean)
          .join("\n"),
      ),
      band("PROJECT"),
      summary(
        "Project / description",
        `${agreement.projectName}${agreement.quoteNumber ? `\nQuote #${agreement.quoteNumber}.` : ""} See Exhibit B for full detail.`,
      ),
      summary("Premises (address)", agreement.address),
      band("COMMERCIAL TERMS"),
      summary(
        "Pricing method",
        "Fixed price, unless a separate Cost-Plus or Time-and-Materials Rider is executed.",
      ),
      summary("Contract Price", money(agreement.price), true),
      summary(
        "Deposit",
        `${money(deposit.amount)} (${deposit.percent}%)\n${deposit.milestone}`,
      ),
      summary("Payment schedule", "See Exhibit C"),
      summary("Allowances & Selections", "See Exhibit D"),
      summary(
        "Project Start Date",
        agreement.estimatedStart
          ? date(agreement.estimatedStart)
          : "____________________",
      ),
      summary(
        "Estimated Completion Date",
        agreement.estimatedCompletion
          ? date(agreement.estimatedCompletion)
          : "____________________",
      ),
    ],
  );
  write(
    "YOU, THE BUYER, MAY CANCEL THIS TRANSACTION AT ANY TIME PRIOR TO MIDNIGHT OF THE THIRD BUSINESS DAY AFTER THE DATE OF THIS TRANSACTION. SEE THE ATTACHED NOTICE OF CANCELLATION FORM FOR AN EXPLANATION OF THIS RIGHT.",
    { bold: true, after: 12 },
  );
  const colWidth = 212,
    ownerX = L + 222;
  function signatureHeight(entry: MsaSignature | undefined) {
    return entry?.signatureMethod === "typed"
      ? Math.max(
          38,
          lines([{ text: entry.name, font: regular }], 8, colWidth - 50)
            .length * 10,
        )
      : 38;
  }
  const staff = agreement.staffSignature,
    customer = agreement.customerSignature;
  const signatureDate = (entry: MsaSignature | undefined, isStaff: boolean) =>
    entry?.signedAt
      ? !isStaff && agreement.transactionDate
        ? agreement.transactionDate
        : easternDate(entry.signedAt)
      : undefined;
  const blockHeight = (
    identity: string,
    entry: MsaSignature | undefined,
    name: string,
    isStaff: boolean,
  ) => {
    const leading = 10.5 * 1.18;
    const measured = (text: string) =>
      lines([{ text, font: regular }], 10.5, colWidth).length * leading;
    return (
      leading +
      9 +
      measured(identity) +
      4 +
      signatureHeight(entry) +
      9 +
      measured(`Print name: ${name}`) +
      7 +
      (isStaff
        ? measured(`Title: ${entry?.title || "____________________"}`) + 7
        : 0) +
      measured(`Date: ${date(signatureDate(entry, isStaff))}`) +
      8
    );
  };
  space(
    28 +
      Math.max(
        blockHeight(msaCompanyName, staff, staff.name, true),
        blockHeight(
          agreement.owner,
          customer,
          customer?.name || agreement.owner,
          false,
        ),
      ),
  );
  write(
    "The Parties have executed this Agreement as of the date first written above.",
    { after: 12 },
  );
  const signatureTop = y;
  function signatureColumn(
    x: number,
    isStaff: boolean,
    entry: MsaSignature | undefined,
  ) {
    y = signatureTop;
    write(isStaff ? "CONTRACTOR" : "OWNER", {
      x,
      maxWidth: colWidth,
      bold: true,
      after: 9,
    });
    write(isStaff ? msaCompanyName : agreement.owner, {
      x,
      maxWidth: colWidth,
      after: 4,
    });
    const area = signatureHeight(entry),
      signatureX = x + 48,
      signatureWidth = colWidth - 50;
    page.drawText(isStaff ? "By:" : "Signature:", {
      x,
      y: y - area + 7,
      font: regular,
      size: 10.5,
      color: black,
    });
    page.drawLine({
      start: { x: signatureX, y: y - area + 5 },
      end: { x: x + colWidth, y: y - area + 5 },
      color: rule,
      thickness: 0.5,
    });
    if (entry?.signedAt) {
      if (entry.signatureMethod === "typed") {
        let size = 16;
        while (
          size > 8 &&
          lines([{ text: entry.name, font: regular }], size, signatureWidth)
            .length *
            size *
            1.15 >
            area - 6
        )
          size--;
        lines(
          [{ text: entry.name, font: regular }],
          size,
          signatureWidth,
        ).forEach((line, i) =>
          paint(line, signatureX + 2, y - size - i * size * 1.15, size),
        );
      } else
        for (const stroke of entry.signatureStrokes)
          for (let i = 1; i < stroke.length; i++)
            page.drawLine({
              start: {
                x: signatureX + stroke[i - 1][0] * signatureWidth,
                y: y - stroke[i - 1][1] * (area - 8),
              },
              end: {
                x: signatureX + stroke[i][0] * signatureWidth,
                y: y - stroke[i][1] * (area - 8),
              },
              color: black,
              thickness: 1.2,
            });
    }
    y -= area + 9;
    write(
      `Print name: ${entry?.name || (isStaff ? staff.name : agreement.owner)}`,
      { x, maxWidth: colWidth, after: 7 },
    );
    if (isStaff)
      write(`Title: ${entry?.title || "____________________"}`, {
        x,
        maxWidth: colWidth,
        after: 7,
      });
    write(`Date: ${date(signatureDate(entry, isStaff))}`, {
      x,
      maxWidth: colWidth,
    });
    return y;
  }
  const staffEnd = signatureColumn(L, true, staff),
    ownerEnd = signatureColumn(ownerX, false, customer);
  y = Math.min(staffEnd, ownerEnd);

  exhibit("A", "GENERAL TERMS AND CONDITIONS");
  for (const block of msaTermLayout(agreement.generalTerms)) {
    if (!block.text.trim() || block.kind === "title") continue;
    if (block.kind === "article")
      write(block.text, {
        x: L + 72,
        maxWidth: R - L - 72,
        label: block.label,
        bold: true,
        before: 6,
        after: 7,
        keep: true,
      });
    else if (block.kind === "clause")
      write(clauseRuns(block.text), {
        x: L + 36,
        label: block.label,
        keep: block.text.trim().endsWith(":"),
        after: 7,
      });
    else if (block.kind === "list")
      write(block.text, {
        x: L + 50,
        label: block.label,
        labelX: L + 36,
        after: 3,
      });
    else
      write(block.text, {
        bold: block.kind === "notice",
        italic: block.text.startsWith("These General Terms and Conditions"),
        after: 8,
      });
  }
  const approval = () => {
    y -= 8;
    write(
      customer
        ? `Owner approval: ${customer.name}, signed ${date(agreement.transactionDate)}`
        : "Owner initials: ____________    Date: ____________",
    );
  };
  exhibit("B", "SCOPE OF WORK");
  write(
    "The Contractor is responsible only for the Work specifically included below and in the Contract Documents. Work not included is excluded unless added by a written Change Order.",
  );
  write(`Project: ${agreement.projectName}`);
  heading("Work Included:");
  agreement.scope.forEach((item, index) =>
    write(
      [
        { text: `${item.section} - ${item.title}. `, font: bold },
        {
          text: `${item.details || ""} (${money(item.amount)})`,
          font: regular,
        },
      ],
      { x: L + 22, label: `${index + 1}.`, after: 7 },
    ),
  );
  heading("Work Excluded:");
  write(agreement.terms.exclusions);
  write(`Permits: ${agreement.permitResponsibility}`);
  heading("Special site requirements / access limits / salvage items:");
  write(agreement.terms.siteAccess);
  heading("Named subcontractors / consultants (if any):");
  write("None named in the accepted quote.");
  heading("Referenced plans, proposals, and specifications:");
  write(agreement.terms.plans);
  approval();

  exhibit("C", "CONTRACT PRICE AND PAYMENT SCHEDULE");
  write(`Fixed contract price: ${money(agreement.price)}`, { bold: true });
  heading("Payment schedule:");
  const paymentHeader: Row = {
    shaded: true,
    cells: [
      { text: "Payment", bold: true },
      { text: "Milestone / trigger", bold: true },
      { text: "Amount", bold: true, align: "right" },
    ],
  };
  table(
    [143, 203, 98],
    [
      ...paymentRows.map((row, index): Row => ({
        cells: [
          {
            text: `${index === 0 ? "Deposit" : index === paymentRows.length - 1 ? "Final payment" : `Progress payment ${index}`} (${row.percent}%)`,
          },
          { text: row.milestone },
          { text: money(row.amount), align: "right" },
        ],
      })),
      {
        cells: [
          {
            text: "Total Scheduled Payments",
            bold: true,
            span: 2,
            align: "right",
          },
          { text: money(agreement.price), bold: true, align: "right" },
        ],
      },
    ],
    paymentHeader,
  );
  write(
    "An adjustment authorized by a Change Order is paid when stated in that order, or with the next payment otherwise due. Late payments are governed by Section 4.3 of Exhibit A.",
    { italic: true },
  );
  write(`Retainage: ${agreement.terms.retainage}`);
  heading("BUILDER'S RISK INSURANCE");
  write(`Builder's risk insurance: ${agreement.terms.buildersRisk}`);
  heading("OWNER ACKNOWLEDGMENT");
  approval();
  exhibit("D", "SELECTIONS AND ALLOWANCES");
  write(agreement.terms.allowances);
  approval();
  exhibit("E", "PLANS AND SPECIFICATIONS (WHEN APPLICABLE)");
  write(agreement.terms.plans);
  exhibit("F", "CHANGE ORDER FORM");
  write(
    "Use this form to authorize a change to the Work. A Change Order is effective when signed or electronically approved by both Parties.",
  );
  table(
    [148, 148, 148],
    [
      {
        cells: [
          { text: `Project:\n${agreement.projectName}\n${agreement.address}` },
          {
            text: `Contract information:\nContract for: ${agreement.projectName}\nDate: __________`,
          },
          {
            text: "Change Order information:\nChange Order Number: ______\nDate: __________",
          },
        ],
      },
      {
        cells: [
          { text: `Owner:\n${agreement.owner}\n${agreement.address}` },
          { text: "Architect (name and address):\n____________________" },
          { text: `Contractor:\n${msaCompanyName}\n${msaCompanyAddress}` },
        ],
      },
    ],
    undefined,
    9.5,
  );
  heading("THE CONTRACT IS CHANGED AS FOLLOWS:");
  write(
    "Description of change: __________________________________________________________\n____________________________________________________________________________\n____________________________________________________________________________",
    { after: 15 },
  );
  table(
    [346, 98],
    [
      {
        cells: [
          { text: "The original Contract Sum was" },
          { text: money(agreement.price), align: "right" },
        ],
      },
      ...[
        "The net change by previously authorized Change Orders",
        "The Contract Sum prior to this Change Order",
        "The Contract Sum will be increased / decreased / unchanged by this Change Order",
        "The new Contract Sum including this Change Order",
        "The Contract Time will be increased / decreased / unchanged by (days)",
        "The date of Substantial Completion will be",
      ].map((text): Row => ({
        cells: [{ text }, { text: "____________", align: "right" }],
      })),
    ],
    undefined,
    9.5,
  );
  write("Contractor approval: ____________________    Date: ____________");
  write("Owner approval: ________________________    Date: ____________");
  for (let copy = 0; copy < 2; copy++) {
    exhibit("G", `NOTICE OF CANCELLATION${copy ? " (DUPLICATE COPY)" : ""}`);
    write(`Transaction Date: ${date(agreement.transactionDate)}`);
    write(
      "YOU MAY CANCEL THIS TRANSACTION, WITHOUT ANY PENALTY OR OBLIGATION, WITHIN THREE BUSINESS DAYS FROM THE ABOVE DATE.",
      { bold: true },
    );
    write(
      "If you cancel, any property traded in, payments made by you under the contract or sale, and any negotiable instrument executed by you will be returned within ten (10) business days following receipt by the seller of your cancellation notice, and any security interest arising out of the transaction will be canceled.",
    );
    write(
      "If you cancel, you must make available to the seller at your residence, in substantially as good condition as when received, any goods delivered to you under this contract or sale; or you may, if you wish, comply with the seller's instructions regarding the return shipment of the goods at the seller's expense and risk.",
    );
    write(
      "If you make the goods available to the seller and the seller does not pick them up within twenty (20) days after the date of your notice of cancellation, you may retain or dispose of the goods without any further obligation. If you fail to make the goods available to the seller, or if you agree to return the goods to the seller and fail to do so, you remain liable for performance of all obligations under the contract.",
    );
    write(
      `To cancel this transaction, mail or deliver a signed and dated copy of this Notice of Cancellation or any other written notice, or send a telegram, to:\n${legal.cancellationRecipient}.`,
    );
    write(
      `NOT LATER THAN MIDNIGHT OF ${date(agreement.cancellationDeadline)}.`,
    );
    write("I HEREBY CANCEL THIS TRANSACTION.", { bold: true });
    write("Date: ____________________");
    write("Owner's signature: ______________________________");
  }
  pdf.getPages().forEach((sheet, index) => {
    const text = `Page ${index + 1} of ${pdf.getPageCount()}`;
    sheet.drawText(text, {
      x: (W - width(text, regular, 8)) / 2,
      y: 26,
      font: regular,
      size: 8,
      color: black,
    });
  });
  return pdf.save();
}
