import type { GmailSignature } from "./gmail-signature-types";
import type { MarketingEmailFormat } from "./marketing-types";

/** Previously attempted deliveries must never inherit a newly edited Gmail signature. */
export async function marketingSignature(input: {
  emailFormat: MarketingEmailFormat;
  state: string;
  savedHtml?: string | null;
  savedText?: string | null;
  load: () => Promise<GmailSignature>;
}): Promise<GmailSignature | null> {
  if (input.emailFormat !== "text") return null;
  if (["sending", "sent", "failed", "unknown"].includes(input.state))
    return { html: input.savedHtml || "", text: input.savedText || "" };
  return input.load();
}
