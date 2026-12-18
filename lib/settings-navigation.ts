import type {
  BusinessConfig,
  OrganizationCapability,
} from "./business-config-schema";

// Navigation metadata is shared by search, access checks, and the settings shell.
// It describes existing editors; it does not create a second source of settings.
export const settingsSections = [
  {
    id: "company",
    group: "Business",
    label: "Company",
    description: "Contact details, service area, and regional preferences.",
    keywords:
      "name website phone email address timezone locale region project types categories",
    capabilities: ["business.manage", "compliance.manage"],
  },
  {
    id: "brand",
    group: "Business",
    label: "Branding",
    description:
      "Logos and images used in your workspace and customer materials.",
    keywords: "logo banner images pdf",
    capabilities: ["branding.manage"],
  },
  {
    id: "communications",
    group: "Business",
    label: "Email & text",
    description: "Message defaults, email format, and signature fallback.",
    keywords: "signature sender branded plain templates greetings closing sms",
    capabilities: ["business.manage"],
  },
  {
    id: "quotes",
    group: "Business",
    label: "Quotes & payments",
    description:
      "Customer pricing, quote terms, and offline payment instructions.",
    keywords: "price costs pricebook checks payee stripe pdf terms",
    capabilities: ["business.manage", "compliance.manage"],
  },
  {
    id: "portal",
    group: "Business",
    label: "Customer portal",
    description: "Choose what customers can see and do on their project pages.",
    keywords:
      "client schedule calendar tasks working hours requests invoices wallet",
    capabilities: ["business.manage"],
  },
  {
    id: "paperwork",
    group: "Business",
    label: "Paperwork",
    description: "Reusable documents, variables, and signing configuration.",
    keywords: "forms msa contract agreement acceptance signature templates",
    capabilities: ["agreements.manage"],
    module: "agreements",
  },
  {
    id: "access",
    group: "Workspace",
    label: "Team access",
    description: "What each role can see and manage.",
    keywords: "permissions roles navigation tabs team staff",
    capabilities: ["permissions.manage"],
  },
  {
    id: "connections",
    group: "Workspace",
    label: "Connected apps",
    description: "Company email, phone, reviews, and payment connections.",
    keywords: "gmail twilio stripe google business oauth integrations",
    capabilities: ["connections.manage"],
  },
  {
    id: "account",
    group: "Personal",
    label: "My account",
    description: "Your password and personal Google Calendar connection.",
    keywords: "password security calendar sync google",
    capabilities: [],
  },
  {
    id: "preferences",
    group: "Personal",
    label: "Appearance & app",
    description: "Your display preferences and app installation.",
    keywords: "theme dark light install pwa display",
    capabilities: [],
  },
  {
    id: "fields",
    group: "Advanced",
    label: "Custom fields",
    description:
      "Extra information for your team on contacts, projects, and quotes.",
    keywords: "properties metadata staff internal custom fields",
    capabilities: ["business.manage"],
  },
  {
    id: "websites",
    group: "Advanced",
    label: "Website connections",
    description: "Manage the websites that can submit leads for your business.",
    keywords: "intake leads domains DNS sources verification",
    capabilities: ["business.manage"],
  },
  {
    id: "modules",
    group: "Advanced",
    label: "Enabled features",
    description: "Choose the product areas your company uses.",
    keywords:
      "modules payments price book automations media generation door knocking",
    capabilities: ["business.manage"],
  },
  {
    id: "compliance",
    group: "Advanced",
    label: "Messaging policies",
    description: "Consent records and public policy links.",
    keywords: "sms privacy terms legal consent policy version",
    capabilities: ["compliance.manage"],
  },
  {
    id: "alerts",
    group: "Advanced",
    label: "Workspace alerts",
    description: "Company notices displayed to your team.",
    keywords: "banner announcement notifications",
    capabilities: ["alerts.manage"],
  },
  {
    id: "history",
    group: "Advanced",
    label: "Activity history",
    description: "Review changes made in this workspace.",
    keywords: "audit records log history",
    capabilities: ["audit.view"],
  },
  {
    id: "generation",
    group: "Advanced",
    label: "Image generation",
    description: "Model and style defaults for concept images.",
    keywords: "ai models image prompts",
    capabilities: ["generation.manage"],
    module: "imageGeneration",
  },
  {
    id: "developer",
    group: "Advanced",
    label: "Developer tools",
    description: "Workflow credentials and scoped API access.",
    keywords: "keys secrets api webhook credentials tokens",
    capabilities: ["secrets.manage", "api_keys.manage"],
  },
  {
    id: "lifecycle",
    group: "Advanced",
    label: "Workspace management",
    description: "Export, archive, or delete this business workspace.",
    keywords: "organization data export delete archive",
    capabilities: [],
    ownerOnly: true,
  },
  {
    id: "setup",
    group: "Advanced",
    label: "Setup checklist",
    description: "Review connection readiness and delivery checks.",
    keywords: "onboarding getting started setup test",
    capabilities: ["connections.manage"],
  },
] as const;

export type SettingsSection = (typeof settingsSections)[number]["id"];

export function availableSettingsSections(
  config: BusinessConfig,
  role: keyof BusinessConfig["rolePermissions"],
) {
  const owner = role === "owner";
  const capabilities: OrganizationCapability[] = config.rolePermissions[role];
  return settingsSections.filter(
    (section) =>
      (!("ownerOnly" in section) || owner) &&
      (!("module" in section) || config.modules[section.module]) &&
      (owner ||
        section.capabilities.length === 0 ||
        section.capabilities.some((capability) =>
          capabilities.includes(capability),
        )),
  );
}

export function matchesSettingsSearch(
  section: (typeof settingsSections)[number],
  query: string,
) {
  const haystack =
    `${section.label} ${section.description} ${section.keywords}`.toLowerCase();
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function resolveSettingsSection(
  hash: string,
): SettingsSection | undefined {
  const id = hash.replace(/^#/, "");
  // Preserve bookmarks and the targets used by OAuth callbacks and onboarding.
  const aliases: Record<string, SettingsSection> = {
    business: "company",
    workspace: "preferences",
    "connection-google-mail": "connections",
    "connection-google-business": "connections",
    "connection-twilio": "connections",
    "connection-stripe": "connections",
    "connection-google-calendar": "account",
  };
  return (
    aliases[id] || settingsSections.find((section) => section.id === id)?.id
  );
}
