import { expect, test } from "@playwright/test";
import {
  isNumericDescription,
  looksLikeGibberishName,
  MIN_FORM_FILL_MS,
  quarantineRecord,
  screenWebsiteLead,
  stateForZip,
  type SpamScreenInput,
} from "../lib/website-lead-spam";
import { parseWebsiteLead } from "../lib/website-lead-input";
import {
  isActiveFunnelLead,
  isQuarantinedSpam,
  leadDisposition,
  notSpamRestorePatch,
} from "../lib/leads";
import { isCustomerLead } from "../lib/contacts";
import type { Lead } from "../lib/types";

// The 8 bot submissions received 11/24–11/30. Names, descriptions, ZIPs,
// addresses and area codes are as submitted; phone line numbers and emails are
// replaced with fictional values that keep the same pattern (the bots used
// third-party addresses).
const botSubmissions: Array<SpamScreenInput & { id: string }> = [
  {
    id: "0de98e9a",
    firstName: "Fdkd",
    lastName: "Edhcr",
    email: "q.w.e.r.t.y.u92.8@gmail.com",
    phone: "+14925550101",
    zip: "80024",
    address: "Nsbrbi",
    description: "9491367919",
  },
  {
    id: "9c3466a1",
    firstName: "Irkgcs",
    lastName: "Aqyexv",
    email: "r.p.o.h.ari@gmail.com",
    phone: "+18215550102",
    zip: "34474",
    address: "Xlmcp",
    description: "2336584639",
  },
  {
    id: "e6796487",
    firstName: "Gzwhaj",
    lastName: "Jtdjbyusm",
    email: "someone.else@example-company.com",
    phone: "+13225550103",
    zip: "17499",
    address: "Ipvuhqrzvu",
    description: "2503044774",
  },
  {
    id: "aa0822b1",
    firstName: "Pwjqfwy",
    lastName: "Hjuvpckl",
    email: "n.m.a.r.i.e.x@gmail.com",
    phone: "+12885550104",
    zip: "80012",
    address: "Ogwquk",
    description: "8882919260",
  },
  {
    id: "33082687",
    firstName: "Ffnza",
    lastName: "Ivicdbs",
    email: "dispatch@example-trucking.com",
    phone: "+13005550105",
    zip: "66991",
    address: "Wbwcry",
    description: "5769365485",
  },
  {
    id: "1c4aae6c",
    firstName: "Msqvq",
    lastName: "Szgcmhv",
    email: "services@example.net",
    phone: "+14145550106",
    zip: "74337",
    address: "Qoyoqzdhvr",
    description: "8787950796",
  },
  {
    id: "c89da042",
    firstName: "Moun",
    lastName: "Vyqbkocnj",
    email: "someone@example.org",
    phone: "+19895550107",
    zip: "34254",
    address: "Dsuqx",
    description: "2922590804",
  },
  {
    id: "2717081d",
    firstName: "Vcim",
    lastName: "Catvc",
    email: "5555550108@vtext.com",
    phone: "+13285550108",
    zip: "45816",
    address: "Drttjgad",
    description: "5707200348",
  },
];

const realLeads: Array<SpamScreenInput & { label: string }> = [
  {
    label: "NC bathroom lead",
    firstName: "Jordan",
    lastName: "Mitchell",
    email: "jordan.mitchell@example.com",
    phone: "+19195550123",
    zip: "27513",
    address: "123 Maple Ridge Dr",
    description:
      "Remodel guest bathroom, replace the tub with a walk-in shower",
  },
  {
    label: "out-of-state homeowner",
    firstName: "Katherine",
    lastName: "Schmidt",
    email: "kschmidt@example.com",
    phone: "+17035550142",
    zip: "22101",
    address: "4512 Old Dominion Dr",
    description: "Kitchen remodel for a rental we own in Cary",
  },
  {
    label: "short description",
    firstName: "Bob",
    lastName: "Wright",
    email: "bob@example.com",
    phone: "+19845550188",
    zip: "27601",
    address: "9 Oak St",
    description: "bath",
  },
  {
    label: "NC homeowner with an out-of-state cell",
    firstName: "George",
    lastName: "Hutchinson",
    email: "g.hutchinson@example.com",
    phone: "+15405550199",
    zip: "27613",
    address: "2912 Pine Ln",
    description: "Remodel guest bathroom floor and tub",
  },
  {
    label: "out-of-state with an unusual name",
    firstName: "Zbigniew",
    lastName: "Brzezinski",
    email: "zb@example.com",
    phone: "+13125550111",
    zip: "60601",
    address: "100 Lake Shore Dr",
    description: "Thinking about a basement for our new house in Apex",
  },
  {
    label: "NC lead who typed only a city and a phone number",
    firstName: "Maria",
    lastName: "Nguyen",
    email: "maria.nguyen@example.com",
    phone: "+19195550177",
    zip: "27587",
    address: "Raleigh",
    description: "",
  },
  {
    label: "NC lead who put their number in the description",
    firstName: "Tariq",
    lastName: "Iqbal",
    email: "tariq@example.com",
    phone: "+19195550166",
    zip: "27519",
    address: "55 Elm Ct",
    description: "919-555-0166",
  },
  {
    label: "lead with no ZIP or phone",
    firstName: "Sam",
    lastName: "Lee",
    email: "sam@example.com",
    description: "Deck",
  },
];

test("all 8 bot submissions since 11/24 are quarantined", () => {
  for (const submission of botSubmissions) {
    const result = screenWebsiteLead(submission);
    expect(result.quarantine, submission.id).toBe(true);
    expect(result.heuristicCount, submission.id).toBeGreaterThanOrEqual(3);
    expect(
      result.signals.map((signal) => signal.code),
      submission.id,
    ).toEqual(
      expect.arrayContaining([
        "numeric_description",
        "out_of_area",
        "address_without_number",
      ]),
    );
  }
});

test("realistic leads pass through, including out-of-state and short ones", () => {
  for (const lead of realLeads) {
    const result = screenWebsiteLead(lead);
    expect(result.quarantine, lead.label).toBe(false);
    expect(result.heuristicCount, lead.label).toBeLessThan(2);
  }
});

test("one heuristic signal alone never quarantines", () => {
  expect(screenWebsiteLead({ firstName: "Pat", zip: "90210" }).quarantine).toBe(
    false,
  );
  expect(
    screenWebsiteLead({ firstName: "Pat", description: "9195550100" })
      .quarantine,
  ).toBe(false);
  expect(
    screenWebsiteLead({ firstName: "Pat", email: "9195550100@vtext.com" })
      .quarantine,
  ).toBe(false);
  expect(
    screenWebsiteLead({ firstName: "Pat", phone: "+13005550100" }).quarantine,
  ).toBe(false);
  // ZIP and phone geography share one signal.
  const geography = screenWebsiteLead({
    firstName: "Pat",
    zip: "22101",
    phone: "+12125550100",
  });
  expect(geography.heuristicCount).toBe(1);
  expect(geography.quarantine).toBe(false);
});

test("hard signals quarantine alone; missing optional fields are ignored", () => {
  const real = realLeads[0];
  const receivedAt = Date.parse("2026-12-01T15:00:00.000Z");
  expect(
    screenWebsiteLead({ ...real, raw: { website: "http://spam.example" } })
      .quarantine,
  ).toBe(true);
  expect(
    screenWebsiteLead({ ...real, raw: { company_url: "x" } }).signals[0]?.code,
  ).toBe("honeypot");
  expect(
    screenWebsiteLead({ ...real, raw: { website: "  " } }).quarantine,
  ).toBe(false);
  expect(
    screenWebsiteLead({
      ...real,
      receivedAt,
      raw: { form_rendered_at: receivedAt - 1_200 },
    }).signals.map((signal) => signal.code),
  ).toEqual(["too_fast"]);
  expect(
    screenWebsiteLead({
      ...real,
      receivedAt,
      raw: {
        form_rendered_at: new Date(
          receivedAt - MIN_FORM_FILL_MS - 1,
        ).toISOString(),
      },
    }).quarantine,
  ).toBe(false);
  // Epoch seconds are accepted too.
  expect(
    screenWebsiteLead({
      ...real,
      receivedAt,
      raw: { form_rendered_at: Math.floor(receivedAt / 1000) },
    }).quarantine,
  ).toBe(true);
  expect(screenWebsiteLead({ ...real, raw: {} }).quarantine).toBe(false);
  expect(
    screenWebsiteLead({ ...real, raw: { form_rendered_at: "nope" } })
      .quarantine,
  ).toBe(false);
});

test("signal helpers", () => {
  for (const [first, last] of botSubmissions.map((s) => [
    s.firstName,
    s.lastName,
  ]))
    expect(looksLikeGibberishName(first, last), `${first} ${last}`).toBe(true);
  for (const lead of realLeads)
    expect(
      looksLikeGibberishName(lead.firstName, lead.lastName),
      lead.label,
    ).toBe(false);
  for (const name of [
    "Bradley Barker",
    "Maureen Hampton",
    "Kevin Grove",
    "Elizabeth Soto",
    "Carla Witherington",
    "Christopher Strickland",
    "Mary Wright",
    "Angus McDonald",
    "Lloyd Llewellyn",
    "Siobhan O'Brien",
    "Anh Tran",
  ]) {
    const [first, ...rest] = name.split(" ");
    expect(looksLikeGibberishName(first, rest.join(" ")), name).toBe(false);
  }
  expect(isNumericDescription("5707200348")).toBe(true);
  expect(isNumericDescription("(919) 555-0100")).toBe(true);
  expect(isNumericDescription("2 bathrooms")).toBe(false);
  expect(isNumericDescription("1200")).toBe(false);
  expect(stateForZip("27513")).toBe("NC");
  expect(stateForZip("28801-1234")).toBe("NC");
  expect(stateForZip("80024")).toBe("CO");
});

test("control fields are not stored as submitted answers", () => {
  const parsed = parseWebsiteLead({
    first_name: "Jordan",
    email: "jordan@example.com",
    website: "",
    company_url: "",
    form_rendered_at: 1_764_600_000_000,
    "cf-turnstile-response": "token",
    preferred_time: "Mornings",
  });
  expect(parsed.otherSubmittedFields).toEqual({ preferred_time: "Mornings" });
});

test("quarantined leads stay out of the funnel until marked Not spam", () => {
  const at = "2026-12-01T01:27:07.825Z";
  const lead: Lead = {
    id: "2717081d-3026-43ef-8b62-9ae5a73e5fd4",
    contactId: "c5210980-5081-45b7-b705-e7575986c396",
    name: "Vcim Catvc",
    project: "Other",
    projectDescription: "5707200348",
    status: "New",
    disposition: "Spam",
    spamQuarantine: quarantineRecord(screenWebsiteLead(botSubmissions[7]), at),
    source: "Website form",
    submittedAt: at,
    createdAt: at,
    updatedAt: at,
  };
  expect(isQuarantinedSpam(lead)).toBe(true);
  expect(leadDisposition(lead)).toBe("Spam");
  expect(isActiveFunnelLead(lead)).toBe(false);
  expect(isCustomerLead(lead)).toBe(false);
  // Legacy Spam without a quarantine record still reads as Junk.
  expect(leadDisposition({ ...lead, spamQuarantine: undefined })).toBe("Junk");

  const restoredAt = "2026-12-01T14:00:00.000Z";
  const patch = notSpamRestorePatch(
    { ...lead, status: "Follow-up" },
    { id: "u1", name: "Walker" },
    restoredAt,
  );
  expect(patch.disposition).toBe("Active");
  expect(patch.status).toBe("New");
  expect(patch.spamQuarantine?.restoredAt).toBe(restoredAt);
  expect(patch.dispositionHistory?.at(-1)).toMatchObject({
    from: "Spam",
    to: "Active",
    byName: "Walker",
  });
  const restored = { ...lead, ...patch };
  expect(isQuarantinedSpam(restored)).toBe(false);
  expect(isActiveFunnelLead(restored)).toBe(true);
  expect(() =>
    notSpamRestorePatch(restored, { id: "u1", name: "W" }),
  ).toThrow();
});
