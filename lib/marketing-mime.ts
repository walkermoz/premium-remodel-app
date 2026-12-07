import { randomBytes } from "node:crypto";
import {
  renderMarketingMessage,
  type MarketingMessageContent,
} from "./marketing-message";
export class MarketingHeaderError extends Error {}
function cleanHeader(value: string) {
  if (/[\r\n\x00-\x1f\x7f]/.test(value))
    throw new MarketingHeaderError("Email headers contain invalid characters.");
  return value;
}
function encodedSubject(subject: string) {
  return `=?UTF-8?B?${Buffer.from(cleanHeader(subject), "utf8").toString("base64")}?=`;
}

function mimeBody(value: string) {
  return (
    Buffer.from(value, "utf8")
      .toString("base64")
      .match(/.{1,76}/g)
      ?.join("\r\n") || ""
  );
}

export type MarketingMessageInput = MarketingMessageContent & {
  unsubscribeUrl: string;
};

export function marketingRawMessage(input: MarketingMessageInput) {
  if (input.emailFormat === "text")
    return Buffer.from(
      [
        `From: ${encodedSubject(input.businessName)} <${cleanHeader(input.sender)}>`,
        `To: ${cleanHeader(input.recipient)}`,
        `Subject: ${encodedSubject(input.subject)}`,
        `List-Unsubscribe: <${cleanHeader(input.unsubscribeUrl)}>`,
        "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
        "",
        mimeBody(input.body),
        "",
      ].join("\r\n"),
      "utf8",
    ).toString("base64url");
  const rendered = renderMarketingMessage(input);
  const boundary = `servicebuddy-marketing-${randomBytes(12).toString("hex")}`;
  const alternativeBoundary = `servicebuddy-marketing-alternative-${randomBytes(12).toString("hex")}`;
  const contentBoundary = input.logo ? alternativeBoundary : boundary;
  return Buffer.from(
    [
      `From: ${encodedSubject(input.businessName)} <${cleanHeader(input.sender)}>`,
      `To: ${cleanHeader(input.recipient)}`,
      `Subject: ${encodedSubject(input.subject)}`,
      `List-Unsubscribe: <${cleanHeader(input.unsubscribeUrl)}>`,
      "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
      "MIME-Version: 1.0",
      input.logo
        ? `Content-Type: multipart/related; boundary="${boundary}"`
        : `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      ...(input.logo
        ? [
            `--${boundary}`,
            `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
            "",
          ]
        : []),
      `--${contentBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      mimeBody(rendered.text),
      `--${contentBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      mimeBody(rendered.html),
      ...(input.logo
        ? [
            `--${alternativeBoundary}--`,
            `--${boundary}`,
            'Content-Type: image/png; name="business-logo.png"',
            "Content-Transfer-Encoding: base64",
            "Content-ID: <servicebuddy-business-logo>",
            'Content-Disposition: inline; filename="business-logo.png"',
            "",
            Buffer.from(input.logo)
              .toString("base64")
              .match(/.{1,76}/g)
              ?.join("\r\n") || "",
          ]
        : []),
      `--${boundary}--`,
      "",
    ].join("\r\n"),
    "utf8",
  ).toString("base64url");
}
