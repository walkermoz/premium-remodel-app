import { z } from "zod";

export const customFieldTargets = ["contact", "project", "quote"] as const;
export type CustomFieldTarget = (typeof customFieldTargets)[number];
export const customFieldsSettingsSchema = z.object({
  fields: z
    .array(
      z.object({
        id: z.uuid(),
        label: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .refine(
            (value) => !/[\x00-\x1f\x7f]/.test(value),
            "Use a single-line field label.",
          ),
        target: z.enum(customFieldTargets),
        archived: z.boolean().default(false),
      }),
    )
    .max(100)
    .refine(
      (fields) =>
        new Set(fields.map((field) => field.id)).size === fields.length,
      "Each custom field needs a unique ID.",
    ),
});
export type CustomFieldsSettings = z.infer<typeof customFieldsSettingsSchema>;
export const defaultCustomFields: CustomFieldsSettings = { fields: [] };
export const customFieldValuesSchema = z
  .record(z.uuid(), z.string().max(2000))
  .refine(
    (values) => Object.keys(values).length <= 100,
    "A record supports up to 100 custom fields.",
  );
export type CustomFieldValues = z.infer<typeof customFieldValuesSchema>;

/** Internal values only: absent keys and retired fields survive unrelated edits. */
export function normalizeCustomFieldValues(
  input: unknown,
  settings: CustomFieldsSettings,
  target: CustomFieldTarget,
  existing: CustomFieldValues = {},
): CustomFieldValues {
  const values =
    input === undefined ? {} : customFieldValuesSchema.parse(input);
  const active = new Set(
    settings.fields
      .filter((field) => field.target === target && !field.archived)
      .map((field) => field.id),
  );
  for (const [id, value] of Object.entries(values)) {
    if (
      !active.has(id) &&
      (!Object.hasOwn(existing, id) || existing[id] !== value)
    )
      throw new Error("Only configured active custom fields can be changed.");
  }
  return { ...existing, ...values };
}
