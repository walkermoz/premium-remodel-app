import sanitizeHtml from "sanitize-html";
import { Parser } from "htmlparser2";
import type { GmailSignature } from "./gmail-signature-types";

export const googleMailSignatureScope =
  "https://www.googleapis.com/auth/gmail.settings.basic";
export class GmailSignatureError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

function absoluteUrl(value: string | undefined, image = false) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return (image
      ? ["http:", "https:"]
      : ["http:", "https:", "mailto:", "tel:"]
    ).includes(url.protocol)
      ? value
      : "";
  } catch {
    return "";
  }
}

function signatureText(html: string) {
  let text = "";
  const anchors: Array<{ href: string; start: number }> = [];
  const blocks = new Set(["div", "p", "tr", "table", "li"]);
  const newline = () => {
    if (text && !text.endsWith("\n")) text += "\n";
  };
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (blocks.has(name)) newline();
        if (name === "br") text += "\n";
        if (name === "img") text += attributes.alt || "";
        if (name === "a")
          anchors.push({ href: attributes.href || "", start: text.length });
      },
      ontext(value) {
        text += value;
      },
      onclosetag(name) {
        if (name === "a") {
          const anchor = anchors.pop();
          const label = anchor ? text.slice(anchor.start).trim() : "";
          if (
            anchor?.href &&
            label !== anchor.href &&
            label !== anchor.href.replace(/^(mailto:|tel:)/, "")
          )
            text += ` (${anchor.href})`;
        }
        if (blocks.has(name)) newline();
        if (name === "td") text += " ";
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return text
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Gmail signatures are user-authored HTML, never trusted application markup. */
export function sanitizeGmailSignature(value: string): GmailSignature {
  if (value.length > 32_000)
    throw new GmailSignatureError(
      "The Gmail signature is too large to use. Shorten it in Gmail first.",
      400,
    );
  const color = /^(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/i;
  const spacing =
    /^(?:-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)?|auto)(?:\s+(?:-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)?|auto)){0,3}$/;
  const border =
    /^(?:\d+(?:\.\d+)?(?:px|pt)\s+)?(?:solid|dotted|dashed)\s+(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/i;
  const html = sanitizeHtml(value, {
    allowedTags: [
      "a",
      "b",
      "strong",
      "i",
      "em",
      "u",
      "s",
      "span",
      "div",
      "p",
      "br",
      "table",
      "tbody",
      "tr",
      "td",
      "th",
      "img",
      "ul",
      "ol",
      "li",
      "font",
    ],
    allowedAttributes: {
      "*": ["style"],
      a: ["href", "target", "rel"],
      img: ["src", "alt", "width", "height"],
      table: ["cellpadding", "cellspacing", "border", "role"],
      td: ["colspan", "rowspan", "valign", "align"],
      font: ["color", "face", "size"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false,
    allowedStyles: {
      "*": {
        color: [color],
        "background-color": [color],
        "font-family": [/^[a-z\d\s,'"-]+$/i],
        "font-size": [/^\d{1,3}(?:\.\d+)?(?:px|pt|em|rem|%)$/],
        "font-weight": [/^(?:normal|bold|[1-9]00)$/],
        "font-style": [/^(?:normal|italic)$/],
        "text-decoration": [/^(?:none|underline|line-through)$/],
        "text-align": [/^(?:left|center|right)$/],
        "line-height": [/^\d{1,3}(?:\.\d+)?(?:px|pt|em|rem|%)?$/],
        "border-collapse": [/^(?:collapse|separate)$/],
        "border-left": [border],
        "border-right": [border],
        "border-top": [border],
        "border-bottom": [border],
        border: [border],
        padding: [spacing],
        "padding-left": [spacing],
        "padding-right": [spacing],
        "padding-top": [spacing],
        "padding-bottom": [spacing],
        margin: [spacing],
        "margin-left": [spacing],
        "margin-right": [spacing],
        "margin-top": [spacing],
        "margin-bottom": [spacing],
        width: [spacing],
        "max-width": [spacing],
        height: [spacing],
        "vertical-align": [/^(?:top|middle|bottom|baseline)$/],
      },
    },
    transformTags: {
      a: (_name, attributes) => ({
        tagName: "a",
        attribs: {
          ...attributes,
          href: absoluteUrl(attributes.href),
          target: "_blank",
          rel: "noopener noreferrer",
        },
      }),
      img: (_name, attributes) => ({
        tagName: "img",
        attribs: { ...attributes, src: absoluteUrl(attributes.src, true) },
      }),
    },
  }).trim();
  const text = signatureText(html);
  return text || /<img\b[^>]*src=/i.test(html)
    ? { html, text }
    : { html: "", text: "" };
}

export async function fetchGmailSignature(
  token: string,
  sender: string,
  fetcher: typeof fetch = fetch,
): Promise<GmailSignature> {
  let response: Response;
  try {
    response = await fetcher(
      `https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/${encodeURIComponent(sender)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch {
    throw new GmailSignatureError(
      "Could not load the Gmail signature. Try again before sending.",
    );
  }
  if ([401, 403, 404].includes(response.status))
    throw new GmailSignatureError(
      `Reconnect ${sender} from the From menu to allow Gmail signature access.`,
      409,
    );
  if (!response.ok)
    throw new GmailSignatureError(
      "Could not load the Gmail signature. Try again before sending.",
    );
  const data = await response.json().catch(() => null);
  if (
    typeof data?.sendAsEmail !== "string" ||
    data.sendAsEmail.toLowerCase() !== sender.toLowerCase() ||
    (data.signature !== undefined && typeof data.signature !== "string")
  )
    throw new GmailSignatureError(
      "Google did not return the selected sender's signature.",
    );
  return sanitizeGmailSignature(data.signature || "");
}
