import { US_AREA_CODE_STATES } from "./us-area-codes";

/**
 * Server-side spam screen for public website lead submissions.
 *
 * Two kinds of signal:
 * - Hard signals (a filled honeypot field, or a submit faster than
 *   MIN_FORM_FILL_MS after the form rendered) quarantine on their own. Both
 *   fields are optional, so the current website form keeps working unchanged.
 * - Heuristic signals need at least SPAM_HEURISTIC_THRESHOLD distinct hits.
 *   A real out-of-state homeowner, a short description, or an odd name never
 *   quarantines on a single signal. ZIP and phone geography share one signal.
 *
 * A quarantined lead is still saved (disposition "Spam") so staff can restore
 * it, but no workflow, team alert, customer acknowledgement or GoHighLevel copy
 * runs, and the submitter receives the normal success response.
 */

export const SPAM_HEURISTIC_THRESHOLD = 2;
export const MIN_FORM_FILL_MS = 3_000;
export const SERVICE_STATE = "NC";

/** Optional hidden inputs that humans never see and bots tend to fill. */
export const HONEYPOT_FIELDS = ["website", "company_url"] as const;
/** Optional render timestamp (epoch ms or ISO) sent by the website form. */
export const FORM_RENDERED_AT_FIELDS = [
  "form_rendered_at",
  "form_started_at",
] as const;
/** Fields consumed by the spam screen; never stored as submitted answers. */
export const SPAM_CONTROL_FIELDS: readonly string[] = [
  ...HONEYPOT_FIELDS,
  ...FORM_RENDERED_AT_FIELDS,
  "cf-turnstile-response",
  "turnstile_token",
];

export const SMS_GATEWAY_EMAIL_DOMAINS = new Set([
  "vtext.com",
  "vzwpix.com",
  "mypixmessages.com",
  "txt.att.net",
  "mms.att.net",
  "tmomail.net",
  "messaging.sprintpcs.com",
  "pm.sprint.com",
  "sms.myboostmobile.com",
  "myboostmobile.com",
  "mms.cricketwireless.net",
  "sms.cricketwireless.net",
  "msg.fi.google.com",
  "email.uscc.net",
  "mms.uscc.net",
  "text.republicwireless.com",
  "vmobl.com",
  "mmst5.tracfone.com",
  "mymetropcs.com",
  "page.nextel.com",
  "sms.mycricket.com",
]);

export type SpamSignalCode =
  | "honeypot"
  | "too_fast"
  | "numeric_description"
  | "out_of_area"
  | "gibberish_name"
  | "suspicious_email"
  | "address_without_number"
  | "invalid_area_code";

export type SpamSignal = {
  code: SpamSignalCode;
  hard: boolean;
  label: string;
};

export type SpamScreenInput = {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  zip?: string;
  address?: string;
  description?: string;
  /** Raw submitted object; only the optional control fields are read. */
  raw?: unknown;
  /** Server receive time, epoch ms. */
  receivedAt?: number;
};

export type SpamScreenResult = {
  quarantine: boolean;
  signals: SpamSignal[];
  heuristicCount: number;
};

/** Saved on a quarantined lead so staff can see why and restore it. */
export type LeadSpamQuarantine = {
  quarantinedAt: string;
  signals: Array<{ code: SpamSignalCode; label: string; hard: boolean }>;
  restoredAt?: string;
  restoredById?: string;
  restoredByName?: string;
};

const VOWELS = /[aeiouy]/;
const ALLOWED_ONSETS = new Set(
  (
    "bl br ch cl cr dr dw fl fr gh gl gn gr kh kl kn kr ll ph pl pr ps qu rh " +
    "sc sh sk sl sm sn sp sq st sw th tr ts tw wh wr zh ng " +
    "sch scr shr sph spl spr str thr chr phr squ schm schl schw schn schr"
  ).split(" "),
);
// Letter pairs that essentially never occur inside English-language names.
// q is handled separately (q not followed by u).
const RARE_BIGRAMS = new Set(
  (
    "bk cb cd cf cg cj cm cp cv cw cx db dc dk dp dx fb fc fd fg fh fj fk fm " +
    "fn fp fv fw fx fz gc gj gk gv gx gz hc hd hg hj hk hv hx hz jb jc jd jf " +
    "jg jh jj jk jl jm jn jp jr js jt jv jw jx jz kc kd kg kj kv kx kz mx mz " +
    "pv px pz tx vb vc vd vf vg vh vj vk vm vp vt vw vx vz wj wx wz xb xd xg " +
    "xj xk xr xv xz zc zd zf zg zj zk zv zx"
  ).split(" "),
);
const COMMON_CLUSTERS = [
  "sch",
  "tch",
  "ght",
  "str",
  "chr",
  "thr",
  "ngs",
  "nst",
  "rst",
  "lds",
  "rth",
  "nds",
  "ndt",
  "ckl",
  "mpt",
];

/** Count independent "this does not look like a name" indicators. */
export function nameTokenIndicators(token: string): number {
  const word = token.toLowerCase().replace(/[^a-z]/g, "");
  if (word.length < 3) return 0;
  if (!VOWELS.test(word)) return word.length >= 4 ? 3 : 1;
  let score = 0;
  if (!word.startsWith("mc")) {
    const onset = word.match(/^[^aeiouy]+/)?.[0] || "";
    if (onset.length >= 2 && !ALLOWED_ONSETS.has(onset)) score++;
  }
  for (const run of word.match(/[^aeiouy]{4,}/g) || [])
    if (
      run.length >= 5 ||
      !COMMON_CLUSTERS.some((cluster) => run.includes(cluster))
    )
      score++;
  let rare = 0;
  for (let index = 0; index < word.length - 1; index++) {
    const pair = word.slice(index, index + 2);
    if (pair[0] === "q" && pair[1] !== "u") rare++;
    else if (RARE_BIGRAMS.has(pair)) rare++;
  }
  return score + rare;
}

/** True when the name looks like keyboard mash rather than a person. */
export function looksLikeGibberishName(first = "", last = "") {
  const tokens = `${first} ${last}`.split(/[\s\-']+/).filter(Boolean);
  return tokens.some((token) => nameTokenIndicators(token) >= 2);
}

/** Description with no letters that is just a phone-like run of digits. */
export function isNumericDescription(description = "") {
  const text = description.trim();
  if (!text || /\p{L}/u.test(text)) return false;
  const digits = text.replace(/\D/g, "");
  return digits.length >= 7 && /^[\d\s().+\-]+$/.test(text);
}

const ZIP3_STATES: Array<[number, number, string]> = [
  [5, 5, "NY"],
  [6, 9, "PR"],
  [10, 27, "MA"],
  [28, 29, "RI"],
  [30, 38, "NH"],
  [39, 49, "ME"],
  [50, 54, "VT"],
  [55, 55, "MA"],
  [56, 59, "VT"],
  [60, 69, "CT"],
  [70, 89, "NJ"],
  [100, 149, "NY"],
  [150, 196, "PA"],
  [197, 199, "DE"],
  [200, 200, "DC"],
  [201, 201, "VA"],
  [202, 205, "DC"],
  [206, 219, "MD"],
  [220, 246, "VA"],
  [247, 268, "WV"],
  [270, 289, "NC"],
  [290, 299, "SC"],
  [300, 319, "GA"],
  [320, 349, "FL"],
  [350, 369, "AL"],
  [370, 385, "TN"],
  [386, 397, "MS"],
  [398, 399, "GA"],
  [400, 427, "KY"],
  [430, 459, "OH"],
  [460, 479, "IN"],
  [480, 499, "MI"],
  [500, 528, "IA"],
  [530, 549, "WI"],
  [550, 567, "MN"],
  [570, 577, "SD"],
  [580, 588, "ND"],
  [590, 599, "MT"],
  [600, 629, "IL"],
  [630, 658, "MO"],
  [660, 679, "KS"],
  [680, 693, "NE"],
  [700, 714, "LA"],
  [716, 729, "AR"],
  [730, 749, "OK"],
  [750, 799, "TX"],
  [800, 816, "CO"],
  [820, 831, "WY"],
  [832, 838, "ID"],
  [840, 847, "UT"],
  [850, 865, "AZ"],
  [870, 884, "NM"],
  [885, 885, "TX"],
  [889, 898, "NV"],
  [900, 961, "CA"],
  [967, 968, "HI"],
  [970, 979, "OR"],
  [980, 994, "WA"],
  [995, 999, "AK"],
];

export function stateForZip(zip = ""): string | undefined {
  const match = zip.trim().match(/^(\d{3})\d{2}(?:-\d{4})?$/);
  if (!match) return undefined;
  const prefix = Number(match[1]);
  return ZIP3_STATES.find(
    ([low, high]) => prefix >= low && prefix <= high,
  )?.[2];
}

/** NANP area code for a +1 number, or undefined for non-NANP numbers. */
export function nanpAreaCode(phone = "") {
  const digits = phone.replace(/\D/g, "");
  const national =
    digits.length === 11 && digits.startsWith("1")
      ? digits.slice(1)
      : digits.length === 10
        ? digits
        : "";
  return national ? national.slice(0, 3) : undefined;
}

export function areaCodeState(areaCode: string): string | undefined {
  return US_AREA_CODE_STATES[areaCode];
}

function suspiciousEmail(email = "") {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  if (!domain) return false;
  if (SMS_GATEWAY_EMAIL_DOMAINS.has(domain)) return true;
  // Gmail ignores dots, so heavily dotted local parts are a common bot trick.
  if (
    (domain === "gmail.com" || domain === "googlemail.com") &&
    (local.match(/\./g) || []).length >= 3
  )
    return true;
  return false;
}

function addressWithoutNumber(address = "") {
  const text = address.trim();
  if (!text) return false;
  return !/\d/.test(text) && !/\s/.test(text);
}

function readField(raw: unknown, key: string): unknown {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)[key]
    : undefined;
}

function renderedAtMs(raw: unknown): number | undefined {
  for (const key of FORM_RENDERED_AT_FIELDS) {
    const value = readField(raw, key);
    if (value == null || value === "") continue;
    const parsed =
      typeof value === "number"
        ? value
        : /^\d{10,14}$/.test(String(value))
          ? Number(value)
          : Date.parse(String(value));
    if (Number.isFinite(parsed)) {
      // Accept epoch seconds as well as milliseconds.
      return parsed < 1e12 ? parsed * 1000 : parsed;
    }
  }
  return undefined;
}

export function screenWebsiteLead(input: SpamScreenInput): SpamScreenResult {
  const signals: SpamSignal[] = [];
  const add = (code: SpamSignalCode, hard: boolean, label: string) =>
    signals.push({ code, hard, label });

  const honeypot = HONEYPOT_FIELDS.find((key) => {
    const value = readField(input.raw, key);
    return value != null && String(value).trim() !== "";
  });
  if (honeypot) add("honeypot", true, `Hidden ${honeypot} field was filled`);

  const renderedAt = renderedAtMs(input.raw);
  const receivedAt = input.receivedAt ?? Date.now();
  if (renderedAt !== undefined && receivedAt - renderedAt < MIN_FORM_FILL_MS)
    add(
      "too_fast",
      true,
      `Submitted ${Math.max(0, Math.round((receivedAt - renderedAt) / 100) / 10)}s after the form loaded`,
    );

  if (isNumericDescription(input.description))
    add("numeric_description", false, "Project description is only a number");

  const zipState = stateForZip(input.zip);
  const areaCode = nanpAreaCode(input.phone);
  const phoneState = areaCode ? areaCodeState(areaCode) : undefined;
  // ZIP and phone geography share one signal: a real out-of-state homeowner
  // (or one with an out-of-state cell number) must never reach the threshold
  // on geography alone. A phone/ZIP state mismatch is recorded in the label.
  if (zipState && zipState !== SERVICE_STATE)
    add(
      "out_of_area",
      false,
      `ZIP ${input.zip} is outside ${SERVICE_STATE}` +
        (phoneState && !phoneState.split("/").includes(zipState)
          ? ` and area code ${areaCode} (${phoneState}) does not match it`
          : ""),
    );

  if (looksLikeGibberishName(input.firstName, input.lastName))
    add("gibberish_name", false, "Name looks like random letters");

  if (suspiciousEmail(input.email))
    add(
      "suspicious_email",
      false,
      "Email is a text-message gateway or a heavily dotted Gmail address",
    );

  if (addressWithoutNumber(input.address))
    add("address_without_number", false, "Address is one word with no number");

  if (areaCode && !phoneState)
    add(
      "invalid_area_code",
      false,
      `Area code ${areaCode} is not a known US area code`,
    );

  const heuristicCount = signals.filter((signal) => !signal.hard).length;
  return {
    quarantine:
      signals.some((signal) => signal.hard) ||
      heuristicCount >= SPAM_HEURISTIC_THRESHOLD,
    signals,
    heuristicCount,
  };
}

export function quarantineRecord(
  result: SpamScreenResult,
  at: string,
): LeadSpamQuarantine {
  return {
    quarantinedAt: at,
    signals: result.signals.map(({ code, label, hard }) => ({
      code,
      label,
      hard,
    })),
  };
}
