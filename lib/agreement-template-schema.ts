import { z } from "zod";
import {
  paperworkConfigurationSchema,
  paperworkVariables,
} from "./paperwork-schema";

export const agreementSourceTypes = [
  "uploaded_pdf",
  "servicebuddy_document",
  "legacy_premium_msa",
] as const;

export const agreementTemplateStatuses = [
  "draft",
  "published",
  "archived",
] as const;

export const agreementFieldTypes = [
  "text",
  "multiline_text",
  "number",
  "currency",
  "date",
  "checkbox",
  "initials",
  "signature",
] as const;

export const agreementSignerRoleSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_-]{1,79}$/),
  label: z.string().trim().min(1).max(120),
  partyType: z.enum(["customer", "staff", "other"]),
  order: z.number().int().min(1).max(50),
  required: z.boolean().default(true),
  nameBinding: z.string().trim().max(160).nullable().default(null),
  emailBinding: z.string().trim().max(160).nullable().default(null),
});

export const agreementFieldSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_-]{1,79}$/),
    label: z.string().trim().min(1).max(160),
    type: z.enum(agreementFieldTypes),
    required: z.boolean().default(false),
    bindingKey: z.string().trim().max(160).nullable().default(null),
    signerRoleId: z.string().trim().max(80).nullable().default(null),
    page: z.number().int().min(1).max(500).nullable().default(null),
    x: z.number().min(0).max(1).nullable().default(null),
    y: z.number().min(0).max(1).nullable().default(null),
    width: z.number().gt(0).max(1).nullable().default(null),
    height: z.number().gt(0).max(1).nullable().default(null),
    placeholder: z.string().max(240).nullable().default(null),
  })
  .superRefine((field, context) => {
    const coordinates = [
      field.page,
      field.x,
      field.y,
      field.width,
      field.height,
    ];
    const present = coordinates.filter((value) => value !== null).length;
    if (present !== 0 && present !== coordinates.length)
      context.addIssue({
        code: "custom",
        message: "A positioned field needs a page, x, y, width, and height.",
      });
    if (
      field.x !== null &&
      field.width !== null &&
      field.x + field.width > 1.000001
    )
      context.addIssue({
        code: "custom",
        message: "The field extends beyond the right edge of the page.",
      });
    if (
      field.y !== null &&
      field.height !== null &&
      field.y + field.height > 1.000001
    )
      context.addIssue({
        code: "custom",
        message: "The field extends beyond the bottom edge of the page.",
      });
  });

export const agreementDocumentBlockSchema = z.object({
  id: z.string().trim().min(1).max(80),
  type: z.enum(["heading", "paragraph", "divider", "page_break"]),
  text: z.string().max(20_000).default(""),
});

export const agreementDocumentContentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  blocks: z.array(agreementDocumentBlockSchema).max(500).default([]),
});

const uniqueIds = <T extends { id: string }>(items: T[]) =>
  new Set(items.map((item) => item.id)).size === items.length;

export const agreementTemplateDefinitionSchema = z
  .object({
    content: agreementDocumentContentSchema.nullable(),
    fields: z.array(agreementFieldSchema).max(500).default([]),
    signerRoles: z.array(agreementSignerRoleSchema).min(1).max(50),
    paperwork: paperworkConfigurationSchema.default(() =>
      paperworkConfigurationSchema.parse({}),
    ),
  })
  .superRefine((definition, context) => {
    for (const block of definition.paperwork.enabled
      ? definition.content?.blocks || []
      : []) {
      for (const match of block.text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
        const key = match[1].trim();
        const field = key.startsWith("fields.")
          ? definition.fields.find((field) => `fields.${field.id}` === key)
          : undefined;
        if (
          field?.type === "signature" ||
          (!field &&
            !paperworkVariables.some(([candidate]) => candidate === key))
        )
          context.addIssue({
            code: "custom",
            path: ["content"],
            message:
              field?.type === "signature"
                ? "Use signature field placement instead of a text variable."
                : `Unknown document variable: ${key}. Choose a configured field or supported data source.`,
          });
      }
    }
    if (definition.paperwork.enabled) {
      if (!definition.signerRoles.some((role) => role.required))
        context.addIssue({
          code: "custom",
          message:
            "Configure at least one required recipient for this paperwork.",
        });
      const configuration = definition.paperwork;
      if (configuration.documentKind !== "custom") {
        if (
          configuration.completion !== "signature" ||
          configuration.audience !== "customer"
        )
          context.addIssue({
            code: "custom",
            message:
              "Quote acceptance and the existing MSA require customer signatures.",
          });
        for (const role of definition.signerRoles.filter(
          (role) => role.required,
        ))
          if (
            !definition.fields.some(
              (field) =>
                field.type === "signature" &&
                field.required &&
                field.signerRoleId === role.id,
            )
          )
            context.addIssue({
              code: "custom",
              message: `Add a required signature for ${role.label}.`,
            });
        if (
          !definition.signerRoles.some(
            (role) => role.required && role.partyType === "customer",
          )
        )
          context.addIssue({
            code: "custom",
            message: "Configure a customer signer for this document.",
          });
        if (configuration.documentKind === "premium_msa") {
          const staff = definition.signerRoles.filter(
            (role) => role.partyType === "staff" && role.required,
          );
          const customer = definition.signerRoles.filter(
            (role) => role.partyType === "customer" && role.required,
          );
          if (
            staff.length !== 1 ||
            customer.length !== 1 ||
            definition.signerRoles.length !== 2 ||
            staff[0]?.order >= customer[0]?.order
          )
            context.addIssue({
              code: "custom",
              message:
                "The existing MSA needs the company representative first and the customer second.",
            });
        }
      }
      if (
        !configuration.inPerson &&
        !(configuration.portal && configuration.audience === "customer")
      )
        context.addIssue({
          code: "custom",
          message: "Enable at least one way to complete this paperwork.",
        });
      if (
        configuration.audience === "staff" &&
        definition.signerRoles.some((role) => role.partyType !== "staff")
      )
        context.addIssue({
          code: "custom",
          message: "Staff-only paperwork needs staff recipient roles.",
        });
      for (const field of definition.fields) {
        if (
          field.bindingKey &&
          !paperworkVariables.some(([key]) => key === field.bindingKey)
        )
          context.addIssue({
            code: "custom",
            message: `Choose a supported data source for ${field.label}.`,
          });
        if (field.bindingKey && field.signerRoleId)
          context.addIssue({
            code: "custom",
            message: `${field.label} must use either a data source or a recipient.`,
          });
        if (
          configuration.completion !== "signature" &&
          field.type === "signature"
        )
          context.addIssue({
            code: "custom",
            message: "Remove signature fields or choose Signature required.",
          });
      }
    }
    if (!uniqueIds(definition.fields))
      context.addIssue({
        code: "custom",
        path: ["fields"],
        message: "Field IDs must be unique.",
      });
    if (!uniqueIds(definition.signerRoles))
      context.addIssue({
        code: "custom",
        path: ["signerRoles"],
        message: "Signer role IDs must be unique.",
      });
    const roleIds = new Set(definition.signerRoles.map((role) => role.id));
    definition.fields.forEach((field, index) => {
      if (field.signerRoleId && !roleIds.has(field.signerRoleId))
        context.addIssue({
          code: "custom",
          path: ["fields", index, "signerRoleId"],
          message: "The selected signer role does not exist.",
        });
      if (["signature", "initials"].includes(field.type) && !field.signerRoleId)
        context.addIssue({
          code: "custom",
          path: ["fields", index, "signerRoleId"],
          message: "Signature and initials fields need a signer role.",
        });
    });
    const orders = definition.signerRoles.map((role) => role.order);
    if (new Set(orders).size !== orders.length)
      context.addIssue({
        code: "custom",
        path: ["signerRoles"],
        message: "Each signer role needs a unique signing order.",
      });
  });

export type AgreementField = z.infer<typeof agreementFieldSchema>;
export type AgreementSignerRole = z.infer<typeof agreementSignerRoleSchema>;
export type AgreementDocumentContent = z.infer<
  typeof agreementDocumentContentSchema
>;
export type AgreementTemplateDefinition = z.infer<
  typeof agreementTemplateDefinitionSchema
>;

export const defaultAgreementSignerRoles: AgreementSignerRole[] = [
  {
    id: "customer",
    label: "Customer",
    partyType: "customer",
    order: 1,
    required: true,
    nameBinding: "contact.name",
    emailBinding: "contact.email",
  },
];
