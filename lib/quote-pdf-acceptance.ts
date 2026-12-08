import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
  rgb,
} from "pdf-lib";
import type { SignatureMethod, SignatureStroke } from "./types";
import { drawQuotePdfAcceptance } from "./quote-pdf";

/** Stamp the frozen quote's own acceptance lines; never rebuild its scope or pricing. */
export async function fillQuotePdfAcceptance(
  bytes: Uint8Array,
  signature: {
    signedName: string;
    signatureMethod: SignatureMethod;
    signatureStrokes: SignatureStroke[];
    signedAt: string;
  },
  regional?: { locale?: string; timezone?: string },
) {
  const pdf = await PDFDocument.load(bytes);
  const marker = pdf
    .getKeywords()
    ?.match(/servicebuddy_acceptance_v1=(\d+),([\d.]+)/);
  let location = marker
    ? { page: Number(marker[1]), y: Number(marker[2]) }
    : undefined;
  // Older frozen quotes predate the marker. Their acceptance block was emitted
  // by this same generator as standard-font text with absolute text matrices.
  if (!location)
    for (let index = 0; index < pdf.getPageCount(); index++) {
      const contents = pdf.getPage(index).node.Contents();
      const streams =
        contents instanceof PDFArray
          ? contents.asArray().map((ref) => pdf.context.lookup(ref))
          : [contents];
      let inAcceptance = false;
      for (const stream of streams) {
        if (!(stream instanceof PDFRawStream)) continue;
        const text = Buffer.from(decodePDFRawStream(stream).decode()).toString(
          "latin1",
        );
        for (const block of text.matchAll(/BT\s([\s\S]*?)\sET/g)) {
          const encoded = block[1].match(/<([\da-f]+)>\s*Tj/i);
          if (!encoded) continue;
          const label = Buffer.from(encoded[1], "hex").toString("latin1");
          if (label === "CUSTOMER ACCEPTANCE") inAcceptance = true;
          if (
            inAcceptance &&
            (label.startsWith("Signature:") ||
              label === "Signature" ||
              label === "Print Name")
          ) {
            const matrix = block[1].match(
              /[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+([-\d.]+)\s+([-\d.]+)\s+Tm/,
            );
            if (matrix) location = { page: index, y: Number(matrix[2]) };
          }
        }
      }
    }
  if (!location || !pdf.getPages()[location.page])
    throw Error("The quote acceptance lines could not be located.");
  const page = pdf.getPage(location.page);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const y = location.y;
  // The generator reserves this acceptance area separately from scope and notes.
  page.drawRectangle({
    x: 44,
    y: y - 67,
    width: 524,
    height: 83,
    color: rgb(1, 1, 1),
  });
  drawQuotePdfAcceptance(
    page,
    page.getHeight() - y - 8,
    signature,
    regular,
    regional,
  );
  return pdf.save();
}
