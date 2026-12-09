type RecipientFields = Record<string, unknown> | null | undefined;

function fieldMap(fields: RecipientFields) {
  return new Map(
    Object.entries(fields || {}).map(([key, value]) => [
      key.toLowerCase().replace(/[^a-z0-9]/g, ""),
      value,
    ]),
  );
}

function label(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.replace(/[\r\n\x00-\x1f\x7f]+/g, " ").trim();
  if (
    !text ||
    /^(?:n\/?a|none|null|unknown|not (?:known|available|provided)|[-—]+)$/i.test(
      text,
    ) ||
    /[<>{}@]/.test(text)
  )
    return "";
  return text;
}

/** Use only structured recipient data, never a name copied from the campaign brief. */
export function marketingGreeting(fields: RecipientFields) {
  const values = fieldMap(fields);
  let person = "";
  // An explicit blank override means the mailbox's personal recipient is unconfirmed.
  if (values.has("greetingname")) person = label(values.get("greetingname"));
  else {
    for (const key of [
      "contactname",
      "recipientname",
      "personname",
      "fullname",
    ]) {
      person = label(values.get(key));
      if (person) break;
    }
    if (!person) {
      const first = label(values.get("firstname"));
      const last = label(values.get("lastname"));
      if (first) person = [first, last].filter(Boolean).join(" ");
    }
  }
  if (
    /^(?:owner|manager|team|sales|office|admin|customer|contact)$/i.test(person)
  )
    person = "";
  const company = [
    "companyname",
    "company",
    "businessname",
    "business",
    "organization",
  ]
    .map((key) => label(values.get(key)))
    .find(Boolean);
  return `Dear ${(person || company || "team").replace(/\s*;\s*/g, " and ")},`;
}

/** Remove an opening salutation while retaining any message on the same line. */
export function withoutMarketingGreeting(body: string) {
  let message = body.replace(/\r\n?/g, "\n").trim();
  for (let count = 0; count < 3; count++) {
    const [first, ...rest] = message.split("\n");
    if (
      !/^(?:dear|hi|hey|hello|good (?:morning|afternoon|evening))\b/i.test(
        first,
      )
    )
      break;
    const inline = first.match(
      /^(?:dear|hi|hey|hello|good (?:morning|afternoon|evening))\b[^\n,!:]*[,!:]\s*(.*)$/i,
    );
    const tail = inline?.[1].trim() || "";
    const suffixOnly =
      /^(?:(?:llc|pllc|inc|co|corp|ltd|lp|llp|pc|pa|iii|iv|jr|sr|faia|leed|ap)\.?[\s,:!./]*)+$/i.test(
        tail,
      );
    if (
      (inline && (!tail || suffixOnly)) ||
      (first.length < 100 && !/[,!:?]/.test(first) && rest[0] === "")
    ) {
      message = rest.join("\n").trimStart();
      continue;
    }
    if (!inline) break;
    message = [inline[1], ...rest].join("\n").trimStart();
  }
  return message;
}

export function withMarketingGreeting(body: string, fields: RecipientFields) {
  const greeting = marketingGreeting(fields);
  const normalized = body.replace(/\r\n?/g, "\n").trim();
  const message =
    normalized.startsWith(greeting) &&
    (!normalized[greeting.length] || /\s/.test(normalized[greeting.length]))
      ? normalized.slice(greeting.length).trimStart()
      : withoutMarketingGreeting(normalized);
  return `${greeting}${message ? `\n\n${message}` : ""}`;
}

/** Previously attempted emails must keep the actual content that was sent. */
export function marketingDeliveryGreeting(
  body: string,
  fields: RecipientFields,
  mode: string,
  state: string,
) {
  return mode === "individual" &&
    !["sending", "sent", "failed", "unknown"].includes(state)
    ? withMarketingGreeting(body, fields)
    : body;
}
