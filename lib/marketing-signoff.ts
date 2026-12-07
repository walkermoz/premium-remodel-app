const closingLine =
  /^(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|all the best|best|from)[,.!]?$/i;
const closingPrefix =
  /^(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|all the best|best|from)[,.!]?\s+/i;

function closingParts(body: string, name: string) {
  const lines = body.trimEnd().split(/\r?\n/);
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
) {
  const name = senderName?.trim();
  if (!name) return body.trimEnd();
  const { message } = closingParts(body, name);
  return `${message}\n\nThanks,\n${name}`;
}

export function addMarketingSenderName(
  body: string,
  senderName: string | null,
) {
  const name = senderName?.trim();
  if (!name) return body.trimEnd();
  const { message, closing, signature } = closingParts(body, name);
  return `${message}\n\n${closing || "Thanks,"}\n${signature || name}`;
}
