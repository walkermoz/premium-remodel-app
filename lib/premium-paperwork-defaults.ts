import { agreementTemplateDefinitionSchema } from "./agreement-template-schema";

const customer = {
  id: "customer",
  label: "Customer",
  partyType: "customer",
  order: 2,
  required: true,
};
const staff = {
  id: "staff",
  label: "Premium Remodel representative",
  partyType: "staff",
  order: 1,
  required: true,
};
const signature = (id: string, label: string, role: string) => ({
  id,
  label,
  type: "signature",
  signerRoleId: role,
  required: true,
});
const fields = [
  {
    id: "customer_name",
    label: "Customer",
    type: "text",
    bindingKey: "contact.name",
    required: true,
  },
  {
    id: "project_address",
    label: "Project address",
    type: "text",
    bindingKey: "quote.address",
    required: true,
  },
  {
    id: "quote_total",
    label: "Quote total",
    type: "currency",
    bindingKey: "quote.total",
    required: true,
  },
];

export const premiumPaperworkDefaults = [
  {
    key: "premium_remodel_paperwork_msa",
    name: "Master services agreement",
    description:
      "Your existing Premium Remodel MSA, general terms and exhibits. Review the quote's payment schedule and project terms, then sign as the company representative and collect the customer's signature.",
    definition: agreementTemplateDefinitionSchema.parse({
      content: { title: "Master services agreement", blocks: [] },
      paperwork: {
        enabled: true,
        documentKind: "premium_msa",
        completion: "signature",
        audience: "customer",
        contexts: ["quote"],
        inPerson: true,
        portal: true,
        email: true,
        autoAttach: "never",
      },
      signerRoles: [staff, customer],
      fields: [
        ...fields,
        {
          id: "msa_payment_schedule",
          label: "Payment milestones",
          type: "multiline_text",
          required: true,
          placeholder: "50% — Deposit before work begins",
        },
        {
          id: "msa_permits",
          label: "Permit responsibility",
          type: "text",
          required: true,
        },
        ...[
          ["exclusions", "Exclusions"],
          ["allowances", "Selections and allowances"],
          ["retainage", "Retainage"],
          ["buildersRisk", "Builder’s risk insurance"],
          ["siteAccess", "Site access and utilities"],
          ["plans", "Plans and specifications"],
        ].map(([key, label]) => ({
          id: `msa_${key.toLowerCase()}`,
          label,
          type: "multiline_text",
          required: true,
        })),
        signature(
          "staff_signature",
          "Company representative signature",
          "staff",
        ),
        signature("customer_signature", "Customer signature", "customer"),
      ],
    }),
  },
  {
    key: "premium_remodel_paperwork_quote",
    name: "Quote acceptance",
    description:
      "The actual customer quote PDF, including its scope, pricing, notes and selected photos. Saves a frozen copy with the customer's signature.",
    definition: agreementTemplateDefinitionSchema.parse({
      content: { title: "Quote acceptance", blocks: [] },
      paperwork: {
        enabled: true,
        documentKind: "current_quote",
        completion: "signature",
        audience: "customer",
        contexts: ["quote"],
        inPerson: true,
        portal: true,
        email: true,
        autoAttach: "never",
      },
      signerRoles: [{ ...customer, order: 1 }],
      fields: [
        ...fields,
        signature(
          "customer_signature",
          "Customer quote acceptance",
          "customer",
        ),
      ],
    }),
  },
];
