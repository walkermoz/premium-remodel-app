import { expect, test } from "@playwright/test";
import { parseMarketingCsv, suggestedEmailColumn } from "@/lib/marketing-csv";
import { marketingRecipientEmailSchema } from "@/lib/marketing-recipients";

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

test("CSV import accepts one 1,346-company campaign and rejects rows beyond the cap", () => {
  const lines = Array.from(
    { length: 1346 },
    (_, index) => `person${index}@example.com,Company ${index}`,
  );
  const csv = `email,company_name\n${lines.join("\n")}\n`;
  expect(parseMarketingCsv(csv).rows).toHaveLength(1346);
  expect(() =>
    parseMarketingCsv(
      `email,company_name\n${Array.from({ length: 1501 }, (_, index) => `person${index}@example.com,Company ${index}`).join("\n")}\n`,
    ),
  ).toThrow("1500 companies");
});

test("the CSV preview uses the same email validation as campaign creation", () => {
  expect(
    marketingRecipientEmailSchema.safeParse("valid@example.com").success,
  ).toBe(true);
  for (const email of [
    "%20servicecalls.drainexp@gmail.com",
    "r********@lmht.com",
    "%20fullcirclegrinding@gmail.com",
    "%20%20jrpaving@yahoo.com",
  ]) {
    expect(marketingRecipientEmailSchema.safeParse(email).success).toBe(false);
  }
});
