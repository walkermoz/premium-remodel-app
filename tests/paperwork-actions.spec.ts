import { test, expect } from "@playwright/test";
import {
  paperworkActions,
  portalPaperworkActions,
  staffPaperworkActions,
  staffPaperworkManagementActions,
} from "@/lib/paperwork-actions";
import { paperworkConfigurationSchema } from "@/lib/paperwork-schema";

const configuration = paperworkConfigurationSchema.parse({
  documentKind: "premium_msa",
});
const ids = (actions: ReturnType<typeof paperworkActions>) =>
  actions.map((action) => action.id);

test("action order is fixed regardless of caller order or duplicates", () => {
  expect(
    ids(paperworkActions(["portal", "onsite", "preview", "edit", "preview"])),
  ).toEqual(["edit", "preview", "onsite", "portal"]);
  expect(ids(paperworkActions(["close", "download"]))).toEqual([
    "download",
    "close",
  ]);
});

test("default and saved staff drafts use the same capabilities and order", () => {
  const draft = { status: "draft", configuration };
  expect(staffPaperworkActions({ ...draft, canEdit: true })).toEqual(
    staffPaperworkActions(draft),
  );
  expect(ids(staffPaperworkActions(draft))).toEqual([
    "edit",
    "preview",
    "onsite",
    "portal",
  ]);
  expect(ids(staffPaperworkActions({ ...draft, canEdit: false }))).toEqual([
    "preview",
    "onsite",
    "portal",
  ]);
});

test("shared copies stay frozen and terminal/history copies cannot start signing", () => {
  for (const status of ["sent", "in_progress"]) {
    expect(ids(staffPaperworkActions({ status, configuration }))).toEqual([
      "preview",
      "onsite",
      "portal",
    ]);
  }
  for (const status of ["completed", "void"]) {
    expect(ids(staffPaperworkActions({ status, configuration }))).toEqual([
      "preview",
    ]);
  }
  expect(
    ids(
      staffPaperworkActions({ status: "sent", configuration, history: true }),
    ),
  ).toEqual(["preview", "download"]);
});

test("staff-only and disabled delivery capabilities never offer customer delivery", () => {
  expect(
    ids(
      staffPaperworkActions({
        status: "draft",
        configuration: { ...configuration, audience: "staff" },
      }),
    ),
  ).toEqual(["edit", "preview", "onsite"]);
  expect(
    ids(
      staffPaperworkActions({
        status: "draft",
        configuration: { ...configuration, inPerson: false, portal: false },
      }),
    ),
  ).toEqual(["edit", "preview"]);
});

test("portal customers can preview before completing, without staff actions", () => {
  const document = {
    status: "sent",
    configuration,
    canOpen: true,
    recipientComplete: false,
  };
  expect(ids(portalPaperworkActions(document))).toEqual([
    "preview",
    "complete",
  ]);
  for (const status of ["draft", "void"])
    expect(portalPaperworkActions({ ...document, status })).toEqual([]);
  expect(portalPaperworkActions({ ...document, canOpen: false })).toEqual([]);
  expect(
    ids(portalPaperworkActions({ ...document, recipientComplete: true })),
  ).toEqual(["preview"]);
  expect(
    ids(portalPaperworkActions({ ...document, status: "completed" })),
  ).toEqual(["preview"]);
  expect(ids(portalPaperworkActions({ ...document, history: true }))).toEqual([
    "preview",
  ]);
});

test("signing and non-signing paperwork have explicit, consistent completion labels", () => {
  for (const [completion, label] of [
    ["signature", "Sign document"],
    ["form", "Complete form"],
    ["view", "Review document"],
  ] as const) {
    const config = { ...configuration, completion };
    expect(
      portalPaperworkActions({
        status: "sent",
        configuration: config,
        canOpen: true,
        recipientComplete: false,
      }).find((action) => action.id === "complete")?.label,
    ).toBe(label);
    expect(
      staffPaperworkActions({ status: "draft", configuration: config }).find(
        (action) => action.id === "onsite",
      )?.label,
    ).toBe(completion === "signature" ? "Sign in person" : label);
  }
});

test("revisions and voiding preserve their workflow restrictions", () => {
  expect(ids(staffPaperworkManagementActions("draft", true))).toEqual(["void"]);
  expect(ids(staffPaperworkManagementActions("sent", true))).toEqual([
    "revise",
    "void",
  ]);
  expect(ids(staffPaperworkManagementActions("sent", false))).toEqual(["void"]);
  expect(ids(staffPaperworkManagementActions("completed", true))).toEqual([
    "revise",
  ]);
});
