import type { MarketingCsv } from "./marketing-csv";
import { z } from "zod";

export const marketingRecipientEmailSchema = z.email().max(320);

export type MarketingRecipientRow = {
  email: string;
  fields: Record<string, string>;
};

export function marketingEmailKey(email: string) {
  const [local, domain] = email.trim().toLowerCase().split("@");
  return ["gmail.com", "googlemail.com"].includes(domain)
    ? `${local.split("+")[0].replaceAll(".", "")}@gmail.com`
    : `${local}@${domain}`;
}

export function uniqueMarketingRecipients(
  rows: MarketingRecipientRow[],
  existing: string[] = [],
) {
  const seen = new Set(existing.map(marketingEmailKey));
  const unique: MarketingRecipientRow[] = [];
  let duplicates = 0;
  for (const row of rows) {
    const key = marketingEmailKey(row.email);
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    unique.push({ email: row.email.trim().toLowerCase(), fields: row.fields });
  }
  return { rows: unique, duplicates };
}

export function marketingCsvRecipients(csv: MarketingCsv, emailColumn: string) {
  return csv.rows.map((row) => ({
    email: (row.fields[emailColumn] || "").trim().toLowerCase(),
    fields: row.fields,
  }));
}
