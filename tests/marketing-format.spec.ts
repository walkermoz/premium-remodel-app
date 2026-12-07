import { test, expect } from "@playwright/test";
import { marketingRawMessage } from "@/lib/marketing-mime";
import {
  renderMarketingMessage,
  marketingDeliveryFormat,
} from "@/lib/marketing-message";
import { uniqueMarketingRecipients } from "@/lib/marketing-recipients";

const input = {
  sender: "matt@example.com",
  recipient: "jordan@example.com",
  businessName: "Premium Remodel",
  subject: "An introduction",
  body: "Hi Jordan,\n\nCould we connect?\n\nThanks,\nMatthew Magner",
  website: "https://example.com",
  phone: "9195550100",
  logo: new Uint8Array([1, 2, 3]),
  unsubscribeUrl: "https://example.com/unsubscribe/abc",
};

test("normal email is genuine text/plain and keeps the approved message unchanged", () => {
  const raw = Buffer.from(
    marketingRawMessage({ ...input, emailFormat: "text" }),
    "base64url",
  ).toString("utf8");
  expect(raw).toContain('Content-Type: text/plain; charset="UTF-8"');
  expect(raw).not.toContain("text/html");
  expect(raw).not.toContain("multipart/");
  expect(raw).not.toContain("image/png");
  expect(raw).toContain("List-Unsubscribe:");
  const body = raw
    .split("\r\n\r\n")
    .slice(1)
    .join("\r\n\r\n")
    .replace(/\s/g, "");
  expect(Buffer.from(body, "base64").toString("utf8")).toBe(input.body);
  expect(() =>
    marketingRawMessage({
      ...input,
      emailFormat: "text",
      subject: "Hello\r\nBcc: victim@example.com",
    }),
  ).toThrow("Email headers");
});
test("branded email retains HTML, text alternative and embedded logo", () => {
  const raw = Buffer.from(
    marketingRawMessage({ ...input, emailFormat: "branded" }),
    "base64url",
  ).toString("utf8");
  expect(raw).toContain("multipart/related");
  expect(raw).toContain("text/html");
  expect(raw).toContain("text/plain");
  expect(raw).toContain("Content-ID: <servicebuddy-business-logo>");
});
test("plain preview escapes HTML and sent email format remains frozen", () => {
  const rendered = renderMarketingMessage({
    ...input,
    emailFormat: "text",
    body: 'Hello <script>alert("x")</script>\nThanks,\nMatthew',
  });
  expect(rendered.html).not.toContain("<script>");
  expect(rendered.html).toContain("&lt;script&gt;");
  expect(rendered.html).not.toContain("<img");
  expect(marketingDeliveryFormat("ready", undefined, "text")).toBe("text");
  expect(marketingDeliveryFormat("sent", "text", "branded")).toBe("text");
  expect(marketingDeliveryFormat("sent", undefined, "text")).toBe("branded");
});
test("imports ignore case and Gmail aliases within file and existing recipients", () => {
  const row = (email: string) => ({ email, fields: { contact_name: email } });
  const result = uniqueMarketingRecipients(
    [
      row(" Existing@Example.com "),
      row("new@example.com"),
      row("NEW@example.com"),
      row("matt.name+work@googlemail.com"),
      row("mattname@gmail.com"),
    ],
    ["existing@example.com"],
  );
  expect(result.rows.map((r) => r.email)).toEqual([
    "new@example.com",
    "matt.name+work@googlemail.com",
  ]);
  expect(result.duplicates).toBe(3);
});
