import { test, expect } from "@playwright/test";
import { paperworkStatusLabel } from "@/lib/paperwork-status";

const msa = {
  status: "draft",
  configuration: { completion: "signature" },
  recipients: [
    { partyType: "staff", status: "pending" },
    { partyType: "customer", status: "pending" },
  ],
};

test("paperwork labels track the next signer from unsent through completion", () => {
  expect(paperworkStatusLabel(msa)).toBe("Unsent");
  expect(paperworkStatusLabel({ ...msa, status: "sent" })).toBe(
    "Awaiting company signature",
  );
  expect(
    paperworkStatusLabel({
      ...msa,
      status: "in_progress",
      recipients: [
        { partyType: "staff", status: "signed" },
        { partyType: "customer", status: "viewed" },
      ],
    }),
  ).toBe("Awaiting customer signature");
  expect(paperworkStatusLabel({ ...msa, status: "completed" })).toBe(
    "Completed",
  );
  expect(paperworkStatusLabel({ ...msa, status: "void" })).toBe("Voided");
});

test("quote acceptance and customer-first requests show the actual next recipient", () => {
  expect(
    paperworkStatusLabel({
      ...msa,
      status: "sent",
      recipients: [{ partyType: "customer", status: "pending" }],
    }),
  ).toBe("Awaiting customer signature");
  expect(
    paperworkStatusLabel({
      ...msa,
      status: "in_progress",
      recipients: [
        { partyType: "customer", status: "signed" },
        { partyType: "staff", status: "pending" },
      ],
    }),
  ).toBe("Awaiting company signature");
});

test("forms and other recipients do not claim a customer signature is required", () => {
  expect(
    paperworkStatusLabel({
      ...msa,
      status: "sent",
      configuration: { completion: "form" },
    }),
  ).toBe("Awaiting completion");
  expect(
    paperworkStatusLabel({
      ...msa,
      status: "sent",
      recipients: [{ partyType: "other", status: "pending" }],
    }),
  ).toBe("Awaiting signature");
});
