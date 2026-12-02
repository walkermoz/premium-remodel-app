import { expect, test } from "@playwright/test";
import { parseMarketingCsv, suggestedEmailColumn } from "@/lib/marketing-csv";

test("CSV import keeps quoted commas and line breaks inside one company row", () => {
  const csv = parseMarketingCsv(
    '\uFEFFEmail,Company Name,Notes\r\nhello@example.com,"Smith, Inc.","First line\nSecond line"\r\n',
  );
  expect(suggestedEmailColumn(csv.headers)).toBe("Email");
  expect(csv.rows).toHaveLength(1);
  expect(csv.rows[0].fields).toEqual({
    Email: "hello@example.com",
    "Company Name": "Smith, Inc.",
    Notes: "First line\nSecond line",
  });
});

test("CSV import rejects duplicate column names and unmatched quotes", () => {
  expect(() => parseMarketingCsv("email,Email\na@b.com,a@b.com")).toThrow(
    "unique",
  );
  expect(() => parseMarketingCsv('email,notes\na@b.com,"unfinished')).toThrow(
    "unfinished",
  );
});
