import { z } from "zod";

export const portalSettingsSchema = z.object({
  schedule: z.boolean().default(true),
  tasks: z.enum(["all", "shared", "none"]).default("all"),
  descriptions: z.boolean().default(true),
  requests: z.boolean().default(true),
  invoices: z.boolean().default(true),
  wallet: z.boolean().default(true),
  workingHours: z.string().trim().max(350).default(""),
});
export type PortalSettings = z.infer<typeof portalSettingsSchema>;
export const portalDefaults = portalSettingsSchema.parse({});

export function portalSectionEnabled(
  view: string,
  settings: PortalSettings,
  approved: boolean,
  walletEnabled: boolean,
) {
  switch (view) {
    case "new-request":
    case "requests":
      return settings.requests;
    case "invoices":
      return settings.invoices;
    case "wallet":
      return settings.wallet && walletEnabled;
    case "schedule":
      return settings.schedule && approved;
    default:
      return true;
  }
}

// Scope items use their existing customer visibility flag. A task without a
// published flag remains private in explicit-sharing mode, including old tasks.
export function publishScheduleRow(
  settings: PortalSettings,
  kind: string,
  visible: unknown,
) {
  if (!settings.schedule || visible === false) return false;
  if (kind === "scope") return true;
  return (
    kind === "task" &&
    (settings.tasks === "all" ||
      (settings.tasks === "shared" && visible === true))
  );
}
