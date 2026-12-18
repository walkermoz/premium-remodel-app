import { z } from "zod";
import source from "./msa-general-terms.json" with { type: "json" };
import { msaPermitValues } from "./msa-permits";

const term = z.string().trim().min(1).max(5000);
const schedule = z
  .array(
    z.object({
      id: z.string().trim().min(1).max(80),
      milestone: z.string().trim().min(1).max(500),
      percent: z.number().positive().max(100),
    }),
  )
  .min(1)
  .max(12)
  .refine(
    (steps) =>
      Math.abs(steps.reduce((sum, step) => sum + step.percent, 0) - 100) <
      0.001,
    "Payment milestones must total 100%.",
  )
  .refine(
    (steps) => new Set(steps.map((step) => step.id)).size === steps.length,
    "Each payment milestone needs a unique ID.",
  );
export const legalMsaTemplateSchema = z.object({
  revision: z.number().int().positive(),
  contractorName: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(500),
  entityDescription: z.string().trim().min(1).max(250),
  licenseLabel: z.string().trim().max(200),
  cancellationRecipient: z.string().trim().min(1).max(1000),
  generalTerms: z
    .array(
      z.object({
        style: z.enum(["normal", "Heading 1", "Heading 2"]),
        text: z.string().max(10000),
      }),
    )
    .min(1)
    .max(400)
    .refine(
      (blocks) =>
        blocks.some((block) => block.text.trim()) &&
        blocks.reduce((sum, block) => sum + block.text.length, 0) <= 120000,
      "General terms need document text and must be at most 120,000 characters.",
    ),
  paymentSchedules: z.object({
    general: schedule,
    kitchen: schedule,
    bathroom: schedule,
  }),
  scheduleByProjectType: z
    .record(
      z.string().trim().min(1).max(80),
      z.enum(["general", "kitchen", "bathroom"]),
    )
    .refine(
      (mapping) => Object.keys(mapping).length <= 50,
      "Use up to 50 project-type mappings.",
    )
    .refine(
      (mapping) =>
        new Set(Object.keys(mapping).map((type) => type.toLowerCase())).size ===
        Object.keys(mapping).length,
      "Use each project type only once in schedule assignments.",
    )
    .default({ Kitchen: "kitchen", Bathroom: "bathroom" }),
  defaultTerms: z.object({
    exclusions: term,
    allowances: term,
    retainage: term,
    buildersRisk: term,
    siteAccess: term,
    plans: term,
  }),
  permitResponsibility: z.enum(msaPermitValues),
});
export type LegalMsaTemplate = z.infer<typeof legalMsaTemplateSchema>;
export const legalDocumentSettingsSchema = z.object({
  msa: legalMsaTemplateSchema.nullable().default(null),
  invoice: z
    .object({
      numberPrefix: z
        .string()
        .trim()
        .min(1)
        .max(20)
        .regex(
          /^[A-Za-z0-9_-]+$/,
          "Use letters, numbers, hyphens or underscores.",
        )
        .default("INV-"),
    })
    .default({ numberPrefix: "INV-" }),
});
export type LegalDocumentSettings = z.infer<typeof legalDocumentSettingsSchema>;

export const originalMsaDefaultTerms = {
  exclusions:
    "No additional exclusions are listed. Included work is limited to the accepted quote.",
  allowances: "No material allowances are included.",
  retainage: "No separate retainage applies.",
  buildersRisk: "No builder’s risk insurance is required by default.",
  siteAccess:
    "Owner will provide reasonable site access, available utilities, and a clear work area.",
  plans:
    "The accepted quote and its scope of work are the controlling specifications when no separate plans are attached.",
};
const paymentSteps = [
  {
    id: "deposit",
    milestone: "Deposit after agreement signing and before work begins",
    percent: 50,
  },
  {
    id: "rough-ins",
    milestone:
      "After demolition and plumbing, electrical, and other mechanical rough-ins",
    percent: 25,
  },
  {
    id: "finishes",
    milestone: "After the primary finishes are installed",
    percent: 15,
  },
  {
    id: "final",
    milestone: "After final walkthrough and substantial completion",
    percent: 10,
  },
];
export function defaultLegalDocumentSettings(
  original: boolean,
): LegalDocumentSettings {
  return {
    msa: original
      ? legalMsaTemplateSchema.parse({
          revision: 1,
          contractorName:
            "Premium Living Home Improvement LLC d/b/a Premium Remodel",
          address: "309 Amiable Loop, Cary, North Carolina 27519",
          entityDescription: "a North Carolina limited liability company",
          licenseLabel: "NC General Contractor License No. 109080",
          cancellationRecipient:
            "Premium Living Home Improvement LLC d/b/a Premium Remodel\n309 Amiable Loop, Cary, North Carolina 27519",
          generalTerms: structuredClone(source.blocks),
          paymentSchedules: {
            general: structuredClone(paymentSteps),
            kitchen: paymentSteps.map((step) =>
              step.id === "finishes"
                ? {
                    ...step,
                    milestone:
                      "After cabinets, finishes, and tile are installed",
                  }
                : { ...step },
            ),
            bathroom: paymentSteps.map((step) =>
              step.id === "finishes"
                ? {
                    ...step,
                    milestone:
                      "After waterproofing, tile, and bathroom finishes are installed",
                  }
                : { ...step },
            ),
          },
          scheduleByProjectType: { Kitchen: "kitchen", Bathroom: "bathroom" },
          defaultTerms: { ...originalMsaDefaultTerms },
          permitResponsibility: "Owner obtains and pays",
        })
      : null,
    invoice: { numberPrefix: "INV-" },
  };
}

/** Historical legacy documents are already original-organization-only. Never read current settings here. */
export function frozenMsaLegalTemplate(agreement: {
  legalTemplate?: LegalMsaTemplate;
}): LegalMsaTemplate {
  return agreement.legalTemplate || defaultLegalDocumentSettings(true).msa!;
}
export function legalMsaPaymentSchedule(
  template: LegalMsaTemplate,
  project: { category: string; name: string },
) {
  const exact = Object.keys(template.scheduleByProjectType).find(
    (type) => type.toLowerCase() === project.category.trim().toLowerCase(),
  );
  return structuredClone(
    template.paymentSchedules[
      exact ? template.scheduleByProjectType[exact] : "general"
    ],
  );
}
