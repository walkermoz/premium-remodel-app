const closingLine =
  /^(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|all the best|best|from)[,.!]?$/i;
const closingPrefix =
  /^(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|all the best|best|from)[,.!]?\s+/i;

function contactFooterLine(line: string, businessName?: string) {
  const value = line.trim();
  const business = businessName?.trim().toLowerCase();
  if (
    business &&
    (value.toLowerCase() === business ||
      (/^(?:owner|co-owner|founder|partner|president|ceo|director|manager)\b/i.test(
        value,
      ) &&
        value.toLowerCase().endsWith(business)))
  )
    return true;
  const website = value.replace(/^(?:website|site|url)\s*:\s*/i, "");
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(website)) return true;
  const email = value.replace(/^email\s*:\s*/i, "");
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(email)) return true;
  const phone = value.replace(
    /^(?:phone|office|mobile|cell|direct)\s*:?\s*/i,
    "",
  );
  return /^[+\d\s().-]+$/.test(phone) && phone.replace(/\D/g, "").length >= 7;
}

function closingParts(body: string, name: string, businessName?: string) {
  const lines = body.trimEnd().split(/\r?\n/);
  let footerClosing: string | undefined;
  let footerLines = 0;
  // Models sometimes copy a full business signature from the brief and then
  // add a second closing. Remove the entire trailing signature block.
  if (businessName) {
    while (lines.length) {
      const line = lines.at(-1)!.trim();
      if (!line) lines.pop();
      else if (closingLine.test(line)) {
        footerClosing = line;
        lines.pop();
      } else if (
        line.toLowerCase() === name.toLowerCase() ||
        contactFooterLine(line, businessName)
      ) {
        lines.pop();
        footerLines++;
      } else if (
        footerClosing &&
        name.trim().split(/\s+/).length > 1 &&
        line.toLowerCase().split(/\s+/).at(-1) ===
          name.toLowerCase().split(/\s+/).at(-1) &&
        line.split(/\s+/).length <= 4 &&
        closingLine.test(
          lines
            .slice(0, -1)
            .filter((value) => value.trim())
            .at(-1)
            ?.trim() || "",
        )
      ) {
        lines.pop();
        footerLines++;
      } else break;
    }
  }
  if (footerClosing || footerLines >= 2)
    return {
      message: lines.join("\n").trimEnd(),
      closing: footerClosing,
      signature: undefined,
    };
  const last = lines.at(-1)?.trim() || "";
  let signature: string | undefined;
  if (last.toLowerCase() === name.toLowerCase()) lines.pop();
  else if (
    closingPrefix.test(last) &&
    last.toLowerCase().endsWith(name.toLowerCase())
  ) {
    lines[lines.length - 1] = last.slice(0, -name.length).trim();
  } else if (
    !closingLine.test(last) &&
    closingLine.test(
      lines
        .slice(0, -1)
        .filter((line) => line.trim())
        .at(-1)
        ?.trim() || "",
    )
  ) {
    signature = lines.pop()!.trim();
  }
  let closing: string | undefined;
  while (lines.length) {
    const line = lines.at(-1)!.trim();
    if (!line) lines.pop();
    else if (closingLine.test(line)) closing = lines.pop()!.trim();
    else break;
  }
  return { message: lines.join("\n").trimEnd(), closing, signature };
}

/** Save the complete sign-off so the draft, preview and sent email agree. */
export function generatedMarketingClosing(
  body: string,
  senderName: string | null,
  businessName?: string,
) {
  const name = senderName?.trim();
  if (!name) return body.trimEnd();
  const { message } = closingParts(body, name, businessName);
  return `${message}\n\nThanks,\n${name}`;
}

export function addMarketingSenderName(
  body: string,
  senderName: string | null,
  businessName?: string,
) {
  const name = senderName?.trim();
  if (!name) return body.trimEnd();
  const { message, closing, signature } = closingParts(
    body,
    name,
    businessName,
  );
  return `${message}\n\n${closing || "Thanks,"}\n${signature || name}`;
}
