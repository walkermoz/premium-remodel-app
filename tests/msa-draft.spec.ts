import { expect, test } from "@playwright/test";
import {
  msaPaymentAmounts,
  msaPrefill,
  isMsaReviewPrompt,
  msaExclusionsReviewPrompt,
  msaAllowancesReviewPrompt,
} from "@/lib/msa-draft";
import { msaPermitChoices } from "@/lib/msa-permits";
import type { Project, ScopeItem } from "@/lib/types";

const project: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-10-23T10:00:00.000Z",
  updatedAt: "2026-10-23T10:00:00.000Z",
  name: "Bathroom remodel",
  address: "100 Test Lane, Cary, NC 27513",
  client: "Taylor Customer",
  clientEmail: "taylor@example.com",
  clientPhone: "919-555-0101",
  contractPrice: 4900,
  quoteNumber: "135",
  quoteAcceptedAt: "2026-10-23T10:00:00.000Z",
  startDate: "2026-11-02",
  endDate: "2026-11-20",
  status: "Planning",
  description: "Remodel the primary bathroom.",
  category: "Bathroom",
  cover: "",
};

const item: ScopeItem = {
  id: "22222222-2222-4222-8222-222222222222",
  projectId: project.id,
  createdAt: project.createdAt,
  updatedAt: project.updatedAt,
  title: "Shower waterproofing",
  details: "Waterproof shower walls and floor.",
  quantity: 1,
  unit: "job",
  estimate: 5200,
  subCost: 0,
  materialCost: 0,
  contractorId: "",
  status: "To do",
};

test("permit payment choices preserve an existing company-obtained, owner-paid agreement", () => {
  const legacy = "Premium Remodel obtains; owner pays fees";
  const choices = msaPermitChoices(legacy);
  expect(choices.map((choice) => choice.label)).toEqual([
    "Owner pays",
    "Premium Remodel pays",
    "No permits",
  ]);
  expect(choices[0].value).toBe(legacy);
  expect(msaPermitChoices("No permit required")[0].value).toBe(
    "Owner obtains and pays",
  );
});

test("MSA prefill uses accepted price and agreed kitchen/bathroom defaults", () => {
  const draft = msaPrefill(project, [item]);
  expect(draft.owner).toBe("Taylor Customer");
  expect(draft.contractPrice).toBe(4900);
  expect(draft.priceSource).toBe("accepted price");
  expect(draft.scopeSource).toBe("current scope");
  expect(draft.scope).toEqual([
    {
      section: "Bathroom",
      title: "Shower waterproofing",
      details: "Waterproof shower walls and floor.",
      amount: 5200,
    },
  ]);
  expect(draft.paymentSchedule.map((step) => step.percent)).toEqual([
    50, 25, 15, 10,
  ]);
  expect(draft.paymentSchedule[0].milestone).toContain("before work begins");
  expect(draft.paymentSchedule[2].milestone).toContain("bathroom finishes");
  expect(msaPaymentAmounts(4900, draft.paymentSchedule)).toEqual([
    2450, 1225, 735, 490,
  ]);
  expect(draft.permitResponsibility).toBe("Owner obtains and pays");
  expect(draft.allowances).toContain("No material allowances");
  expect(draft.companySigner).toBe("Assigned when the MSA is sent");
  expect(draft.review.join(" ")).toContain("legal owner");
});

test("MSA keeps the accepted quote scope when project scope later changes", () => {
  const draft = msaPrefill(
    {
      ...project,
      acceptedQuoteScope: [
        {
          section: "Bathroom",
          title: "Original waterproofing",
          details: "Accepted scope",
          amount: 4900,
        },
      ],
    },
    [item],
  );
  expect(draft.scopeSource).toBe("accepted quote");
  expect(draft.scope[0].title).toBe("Original waterproofing");
  expect(draft.review.join(" ")).not.toContain(
    "no accepted-quote scope snapshot",
  );
});

test("payment amounts allocate rounding cents without changing the total", () => {
  const result = msaPaymentAmounts(0.01, [
    { id: "a", milestone: "First", percent: 33.34 },
    { id: "b", milestone: "Second", percent: 33.33 },
    { id: "c", milestone: "Third", percent: 33.33 },
  ]);
  expect(result).toEqual([0.01, 0, 0]);
  expect(result.reduce((sum, amount) => sum + amount, 0)).toBe(0.01);
});

test("older accepted projects identify a live scope total for verification", () => {
  const draft = msaPrefill({ ...project, contractPrice: undefined }, [item]);
  expect(draft.contractPrice).toBe(5200);
  expect(draft.priceSource).toBe("current scope");
  expect(draft.review.join(" ")).toContain("against the accepted quote");
});

test("saved payment terms and quoted allowances override the defaults", () => {
  const draft = msaPrefill(
    {
      ...project,
      category: "Kitchen",
      msaPermitResponsibility: "Premium Remodel obtains; owner pays fees",
      msaPaymentSchedule: [
        { id: "first", milestone: "Deposit", percent: 60 },
        { id: "final", milestone: "Final walkthrough", percent: 40 },
      ],
      msaContractTerms: {
        exclusions: "No structural work",
        allowances: "$5,000 cabinet allowance",
        retainage: "None",
        buildersRisk: "Not required",
        siteAccess: "Weekdays 8–5",
        plans: "Kitchen plan dated October 1",
      },
    },
    [
      {
        ...item,
        title: "Cabinet allowance",
        details: "$5,000 cabinet selection allowance",
      },
    ],
  );
  expect(draft.scheduleSource).toBe("saved");
  expect(draft.paymentSchedule.map((step) => step.percent)).toEqual([60, 40]);
  expect(draft.permitResponsibility).toBe(
    "Premium Remodel obtains; owner pays fees",
  );
  expect(draft.allowances).toBe("$5,000 cabinet allowance");
  expect(draft.siteAccess).toBe("Weekdays 8–5");
});

test("quote allowances are flagged when staff has not set project terms", () => {
  const draft = msaPrefill(project, [
    { ...item, title: "Tile allowance", details: "$1,200 allowance" },
  ]);
  expect(draft.allowances).toContain("accepted quote");
});

test("the production planning allowance does not create a material-allowance review prompt", () => {
  const draft = msaPrefill(
    {
      ...project,
      category: "Kitchen",
      description: "Kitchen remodeling consultation and estimate.",
    },
    [
      {
        ...item,
        title: "Kitchen planning allowance",
        details:
          "Preliminary allowance for kitchen layout and finish planning. Final scope and pricing to be confirmed.",
        estimate: 100,
        materialCost: 0,
      },
    ],
  );
  expect(draft.allowances).toBe("No material allowances are included.");
  expect(draft.scope[0].title).toBe("Kitchen planning allowance");
  expect(draft.scope[0].amount).toBe(100);
});

test("planning wording never hides material or ambiguous allowance terms", () => {
  for (const title of [
    "Tile allowance",
    "Kitchen planning allowance includes $1,200 for materials",
    "Design allowance with cabinet selections",
    "Design allowance and tile allowance",
    "General allowance",
  ]) {
    const draft = msaPrefill(project, [{ ...item, title, details: "" }]);
    expect(draft.allowances, title).toContain("Review the allowance amounts");
  }
  const mixed = msaPrefill(project, [
    {
      ...item,
      title: "Kitchen planning allowance",
      details: "Layout planning.",
    },
    {
      ...item,
      id: "tile",
      title: "Tile allowance",
      details: "$1,200 for tile selection.",
    },
  ]);
  expect(mixed.allowances).toContain("Review the allowance amounts");
  const materialInDescription = msaPrefill(project, [
    {
      ...item,
      title: "Design allowance",
      details: "Includes $500 for cabinet materials.",
    },
  ]);
  expect(materialInDescription.allowances).toContain(
    "Review the allowance amounts",
  );
  const fixedMaterialWork = msaPrefill(project, [
    {
      ...item,
      title: "Kitchen planning allowance",
      details: "Allowance for kitchen layout and finish planning.",
    },
    {
      ...item,
      id: "tile",
      title: "Tile installation",
      details: "Install customer-supplied tile for the quoted fixed price.",
    },
  ]);
  expect(fixedMaterialWork.allowances).toBe(
    "No material allowances are included.",
  );
});

test("saved allowance terms remain authoritative even for planning-only scope", () => {
  const terms = {
    exclusions: "None",
    allowances: "$500 approved selection allowance",
    retainage: "None",
    buildersRisk: "None",
    siteAccess: "Weekdays",
    plans: "Quote scope",
  };
  const draft = msaPrefill({ ...project, msaContractTerms: terms }, [
    { ...item, title: "Design allowance", details: "Design consultation" },
  ]);
  expect(draft.allowances).toBe(terms.allowances);
});

test("explicit no-allowance and no-exclusion statements do not generate review blockers", () => {
  for (const text of [
    "No exclusions. No material allowances are included.",
    "Exclusions: none. Allowances: none.",
    "No work is excluded. No allowances apply.",
  ]) {
    const draft = msaPrefill({ ...project, description: text }, [item]);
    expect(draft.exclusions, text).not.toContain("Review exclusions");
    expect(draft.allowances, text).toBe("No material allowances are included.");
  }
  for (const text of [
    "No exclusions except roof replacement.",
    "Exclusions: none. Structural work not included.",
    "No exclusions beyond roof replacement.",
    "No exclusions for demolition work.",
  ]) {
    expect(
      msaPrefill({ ...project, description: text }, [item]).exclusions,
    ).toBe(msaExclusionsReviewPrompt);
  }
  expect(
    msaPrefill(
      {
        ...project,
        description: "No material allowances except a $500 tile allowance.",
      },
      [item],
    ).allowances,
  ).toBe(msaAllowancesReviewPrompt);
});

test("only the app's unfinished review prompts are rejected, not actual terms beginning with Review", () => {
  expect(isMsaReviewPrompt(msaExclusionsReviewPrompt)).toBe(true);
  expect(
    isMsaReviewPrompt(`  ${msaAllowancesReviewPrompt.toUpperCase()} `),
  ).toBe(true);
  expect(
    isMsaReviewPrompt(
      "Review exclusions with the owner: roof replacement is excluded.",
    ),
  ).toBe(false);
  expect(
    isMsaReviewPrompt(
      "Review the allowance amounts with the owner: $500 for tile selections.",
    ),
  ).toBe(false);
});
