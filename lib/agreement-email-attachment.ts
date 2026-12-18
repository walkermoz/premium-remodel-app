import { randomUUID } from "node:crypto";

// Preserve the complete text or branded MIME part, including inline images.
export function attachAgreementPdf(raw: string, pdf: Uint8Array) {
  const message = Buffer.from(raw, "base64url").toString("utf8");
  const split = message.indexOf("\r\nContent-Type:") + 2;
  if (split < 2) throw new Error("Missing email content.");
  const boundary = "agreement-" + randomUUID();
  return Buffer.from(
    [
      message.slice(0, split) +
        'Content-Type: multipart/mixed; boundary="' +
        boundary +
        '"',
      "",
      "--" + boundary,
      message.slice(split),
      "--" + boundary,
      'Content-Type: application/pdf; name="Signed-agreement.pdf"',
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="Signed-agreement.pdf"',
      "",
      Buffer.from(pdf)
        .toString("base64")
        .match(/.{1,76}/g)
        ?.join("\r\n") || "",
      "--" + boundary + "--",
      "",
    ].join("\r\n"),
    "utf8",
  ).toString("base64url");
}
