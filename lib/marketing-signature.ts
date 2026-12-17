import type { GmailSignature } from "./gmail-signature-types";
import type { MarketingEmailFormat, MarketingMode } from "./marketing-types";

/** Previously attempted deliveries must never inherit a newly edited Gmail signature. */
export async function marketingSignature(input: {
  emailFormat: MarketingEmailFormat;
  mode?: MarketingMode;
  state: string;
  savedHtml?: string | null;
  savedText?: string | null;
  load: () => Promise<GmailSignature>;
}): Promise<GmailSignature | null> {
  if (input.emailFormat !== "text") return null;
  if (["sending", "sent", "failed", "unknown"].includes(input.state))
    return { html: input.savedHtml || "", text: input.savedText || "" };
  // Personalized plain emails already contain the approved sender sign-off.
  if (input.mode === "individual") return null;
  return input.load();
}
