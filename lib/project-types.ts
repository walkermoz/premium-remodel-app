import { z } from "zod";

const typeName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine(
    (value) => !/[\x00-\x1f\x7f]/.test(value),
    "Use a single-line project type.",
  );
export const projectTypesSchema = z
  .object({
    options: z
      .array(typeName)
      .min(1)
      .max(50)
      .refine(
        (items) =>
          new Set(items.map((item) => item.toLocaleLowerCase())).size ===
          items.length,
        "Use each project type only once.",
      ),
    defaultType: typeName,
  })
  .refine((value) => value.options.includes(value.defaultType), {
    path: ["defaultType"],
    message: "Choose a default from the configured project types.",
  });
export type ProjectTypesSettings = z.infer<typeof projectTypesSchema>;
export const defaultProjectTypes: ProjectTypesSettings = {
  options: ["General"],
  defaultType: "General",
};
/** Initial settings for the existing remodeling business, not a runtime tenant override. */
export const premiumProjectTypes: ProjectTypesSettings = {
  options: [
    "Kitchen",
    "Bathroom",
    "Basement",
    "Outdoor",
    "Garage & ADU",
    "Whole home",
    "Deck",
    "Roofing",
    "Siding",
    "Windows",
    "Addition",
    "Other",
  ],
  defaultType: "Other",
};

export function projectTypeOptions(
  settings: ProjectTypesSettings = defaultProjectTypes,
  historical: string[] = [],
) {
  return [...new Set([...settings.options, ...historical.filter(Boolean)])];
}

/** Infer only a configured type. Freeform lead descriptions never create new options. */
export function resolveProjectType(
  input: string,
  settings: ProjectTypesSettings = defaultProjectTypes,
) {
  const normalized = input.trim().toLocaleLowerCase();
  const exact = settings.options.find(
    (option) => option.toLocaleLowerCase() === normalized,
  );
  if (exact) return exact;
  const words = normalized.match(/[\p{L}\p{N}]+/gu) || [];
  const matching = settings.options.find((option) =>
    (option.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) || []).some(
      (token) =>
        token.length >= 3 &&
        words.some(
          (word) =>
            word === token ||
            (Math.min(word.length, token.length) >= 4 &&
              (word.startsWith(token) || token.startsWith(word))),
        ),
    ),
  );
  return matching || settings.defaultType;
}

/** Removed types may remain on their own existing records, never on new work. */
export function validateProjectType(
  input: string,
  settings: ProjectTypesSettings,
  existing?: string,
) {
  const value = input.trim();
  if (existing && value === existing) return value;
  const configured = settings.options.find(
    (option) => option.toLocaleLowerCase() === value.toLocaleLowerCase(),
  );
  if (!configured)
    throw new Error("Choose a configured project type in Company settings.");
  return configured;
}
