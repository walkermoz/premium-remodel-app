const closingLine = /^(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|all the best|best|from)[,.!]?$/i;
const closingPrefix = /^(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|all the best|best|from)[,.!]?\s+/i;

export function addMarketingSenderName(body: string, senderName: string | null) {
  const message = body.trimEnd();
  const name = senderName?.trim();
  if (!name) return message;

  const lines = message.split(/\r?\n/);
  const last = lines.at(-1)?.trim() || "";
  const previous = lines.at(-2)?.trim() || "";
  if (
    last.toLowerCase() === name.toLowerCase() ||
    (last.toLowerCase().endsWith(name.toLowerCase()) &&
      closingPrefix.test(last)) ||
    closingLine.test(previous)
  )
    return message;
  if (closingLine.test(last)) return `${message}\n${name}`;
  return `${message}\n\nBest regards,\n${name}`;
}
