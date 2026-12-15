import { INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT } from "./marketing-limits";

export type MarketingCsvRow = {
  rowNumber: number;
  fields: Record<string, string>;
};

export type MarketingCsv = {
  headers: string[];
  rows: MarketingCsvRow[];
};

/** Small RFC 4180-style parser; quoted commas, quotes, and line breaks are retained. */
export function parseMarketingCsv(source: string): MarketingCsv {
  const input = source.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (quoted || cell === "") {
        quoted = !quoted;
      } else {
        throw new Error("The CSV has a quote in an unquoted field.");
      }
    } else if (character === "," && !quoted) {
      record.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && input[index + 1] === "\n") index++;
      record.push(cell);
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("The CSV has an unfinished quoted field.");
  record.push(cell);
  if (record.some((value) => value.trim())) records.push(record);
  if (records.length < 2)
    throw new Error("Add a header row and at least one company row.");
  const headers = records[0].map((value) => value.trim());
  if (
    headers.length > 40 ||
    headers.some((header) => !header || header.length > 80)
  )
    throw new Error("Use 1–40 named columns with short headings.");
  if (
    new Set(headers.map((header) => header.toLowerCase())).size !==
    headers.length
  )
    throw new Error("CSV column names must be unique.");
  if (records.length > INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT + 1)
    throw new Error(
      `Import up to ${INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT} companies at a time.`,
    );
  return {
    headers,
    rows: records.slice(1).map((values, index) => {
      if (
        values.length > headers.length ||
        values.some((value) => value.length > 500)
      )
        throw new Error(
          `Row ${index + 2} has too many columns or a value over 500 characters.`,
        );
      return {
        rowNumber: index + 2,
        fields: Object.fromEntries(
          headers.map((header, column) => [
            header,
            values[column]?.trim() || "",
          ]),
        ),
      };
    }),
  };
}

export function suggestedEmailColumn(headers: string[]) {
  return (
    headers.find((header) =>
      /^(email|email address|contact email|work email|business email)$/i.test(
        header,
      ),
    ) ||
    headers.find((header) => /email/i.test(header)) ||
    ""
  );
}
