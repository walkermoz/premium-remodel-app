import { escapeEmailHtml, renderBusinessEmail } from "./email-template";
import type { MarketingEmailFormat } from "./marketing-types";
import type { GmailSignature } from "./gmail-signature-types";
import { appendPlainSignature } from "./communications-settings";

export type MarketingMessageContent = {
  sender: string;
  recipient: string;
  businessName: string;
  subject: string;
  body: string;
  website: string;
  phone: string;
  logo?: Uint8Array | null;
  logoUrl?: string;
  emailFormat?: MarketingEmailFormat;
  signature?: GmailSignature | null;
};

export function renderMarketingMessage(
  input: MarketingMessageContent,
  preview = false,
) {
  if (input.emailFormat === "text") {
    const body = input.body;
    const signature = input.signature;
    // If the complete signature was already pasted into the approved message,
    // replace that exact tail with its rich version instead of showing it twice.
    const signatureText = signature?.text.trim() || "";
    const htmlBody =
      signature?.html && signatureText && body.trimEnd().endsWith(signatureText)
        ? body.trimEnd().slice(0, -signatureText.length).trimEnd()
        : body;
    return {
      text: appendPlainSignature(body, signature?.text || ""),
      html: `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px;background:#fff;color:#111;font:15px/1.6 Arial,sans-serif"><div style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeEmailHtml(signature?.html ? htmlBody : appendPlainSignature(body, signature?.text || ""))}</div>${signature?.html ? `<div style="margin-top:20px;font:13px/1.4 Arial,sans-serif">${signature.html}</div>` : ""}</body></html>`,
    };
  }
  const logoSrc = input.logo
    ? preview
      ? `data:image/png;base64,${btoa(Array.from(input.logo, (byte) => String.fromCharCode(byte)).join(""))}`
      : "cid:servicebuddy-business-logo"
    : input.logoUrl &&
        (input.logoUrl.startsWith("https://") ||
          (preview &&
            /^http:\/\/(localhost|127\.0\.0\.1)([:/])/.test(input.logoUrl)))
      ? input.logoUrl
      : "";
  return renderBusinessEmail({
    preheader: input.subject,
    title: input.subject,
    message: input.body,
    showTitle: false,
    logoSrc,
    business: {
      name: input.businessName,
      website: input.website,
      email: input.sender,
      phone: input.phone,
    },
  });
}

export function marketingDeliveryFormat(
  state: string,
  saved: MarketingEmailFormat | null | undefined,
  current: MarketingEmailFormat | null | undefined,
): MarketingEmailFormat {
  return ["sending", "sent", "failed", "unknown"].includes(state)
    ? saved || "branded"
    : current || "branded";
}
