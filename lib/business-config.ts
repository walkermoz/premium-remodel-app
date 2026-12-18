import "server-only";
import { defaultCustomFields } from "./custom-fields";
import { portalDefaults } from "./portal-settings";
import { defaultProjectTypes, premiumProjectTypes } from "./project-types";
import { defaultLegalDocumentSettings } from "./legal-document-settings";
import { supabaseAdmin } from "./supabase/server";
import { HttpError, type WorkspaceUser } from "./auth";
import {
  businessConfigSchema,
  defaultRolePermissions,
  defaultRoleNavigation,
  navigationFromRoles,
  navigationPages,
  type BusinessConfig,
  type NavigationPage,
} from "./business-config-schema";
import { premiumAgreementEnabled } from "./agreements";
import { hasTwilioConnection } from "./twilio-connection-store";
import { workspaceGroups } from "./types";
import { featuresFromModules } from "./business-config-update";
import {
  communicationsDefaults,
  premiumCommunicationsDefaults,
} from "./communications-settings";
export { businessConfigSchema } from "./business-config-schema";
export type { BusinessConfig } from "./business-config-schema";

export function demoBusinessConfig() {
  return initialBusinessConfig("Premium Remodel", true);
}

function initialBusinessConfig(name: string, premium: boolean): BusinessConfig {
  return {
    profile: {
      name,
      website: premium ? "https://premiumremodel.com" : "",
      email: premium ? "contact@premiumremodel.com" : "",
      phone: premium ? "(919) 454-4012" : "",
      addressPriority: premium ? "wake" : "nationwide",
      logoUrl: premium ? "/images/logo.png" : "",
      logoDarkUrl: "",
      logoMarkUrl: "",
      bannerUrl: "",
    },
    features: {
      // Premium Remodel already uses the price book in its live quoting flow.
      // Keep that existing organization behavior while new organizations opt in.
      priceBook: premium,
      payments: premium,
      doorKnocking: true,
      imageGeneration: true,
      media: true,
      agreements: premium,
      twilio: premium,
    },
    modules: {
      priceBook: premium,
      payments: premium,
      doorKnocking: true,
      imageGeneration: true,
      media: true,
      automations: premium,
      agreements: premium,
    },
    compliance: {
      legalName: premium
        ? "Premium Living Home Improvement LLC d/b/a Premium Remodel"
        : "",
      smsProgramName: premium ? "Premium Remodel" : "",
      privacyUrl: premium
        ? "https://www.premiumremodel.com/privacy-policy"
        : "",
      termsUrl: premium
        ? "https://www.premiumremodel.com/terms-and-conditions"
        : "",
      smsPolicyVersion: premium ? "2026-10-21" : "",
      helpEmail: premium ? "contact@premiumremodel.com" : "",
      helpPhone: premium ? "(919) 454-4012" : "",
      checkPayee: premium
        ? "Premium Living Home Improvement LLC d/b/a Premium Remodel"
        : "",
      checkMailingAddress: premium
        ? "309 Amiable Loop, Cary, North Carolina 27519"
        : "",
    },
    regional: {
      country: "US",
      currency: "USD",
      locale: "en-US",
      timezone: "America/New_York",
      serviceArea: premium ? "Wake County, North Carolina" : "",
    },
    quotePreferences: {
      paymentTerms:
        "This quote is an estimate of the services described above, not an invoice. Payment will be collected prior to scheduling of services.",
      showInternalCosts: true,
      showPriceBookPicker: premium,
      showCustomerLineItemPrices: !premium,
      paymentProvider: premium ? "stripe" : "manual",
    },
    customFields: structuredClone(defaultCustomFields),
    portal: { ...portalDefaults },
    projectTypes: structuredClone(
      premium ? premiumProjectTypes : defaultProjectTypes,
    ),
    legalDocuments: defaultLegalDocumentSettings(premium),
    communications: {
      ...(premium ? premiumCommunicationsDefaults : communicationsDefaults),
    },
    navigation: [...navigationPages],
    roleNavigation: defaultRoleNavigation(),
    rolePermissions: defaultRolePermissions(),
  };
}

export async function getBusinessConfig(
  user: WorkspaceUser,
): Promise<BusinessConfig> {
  return getBusinessConfigForOrganization(user.organizationId);
}

export async function getBusinessConfigForOrganization(
  organizationId: string,
): Promise<BusinessConfig> {
  const admin = supabaseAdmin();
  const [organization, saved, twilioConnected] = await Promise.all([
    admin
      .from("organizations")
      .select("name")
      .eq("id", organizationId)
      .single(),
    admin
      .from("remodel_business_config")
      .select(
        "updated_at,profile,features,modules,compliance,regional,quote_preferences,communications,portal,custom_fields,project_types,legal_documents,navigation,role_navigation,role_permissions",
      )
      .eq("organization_id", organizationId)
      .maybeSingle(),
    hasTwilioConnection(organizationId),
  ]);
  if (organization.error) throw organization.error;
  if (saved.error) throw saved.error;
  const defaults = initialBusinessConfig(
    organization.data.name,
    premiumAgreementEnabled(organizationId),
  );
  defaults.features.twilio = twilioConnected;
  if (!saved.data) return defaults;
  const legacyNavigation = saved.data.navigation?.length
    ? saved.data.navigation
    : defaults.navigation;
  const savedRoles = saved.data.role_navigation || {};
  const mediaWasPreviouslyUnavailable =
    typeof (saved.data.modules as Record<string, unknown> | null)?.media !==
    "boolean";
  const roleNavigation = Object.fromEntries(
    workspaceGroups.map((group) => {
      const configured =
        (savedRoles[group] as NavigationPage[] | undefined) ||
        defaults.roleNavigation[group];
      const effective = configured.filter((page) =>
        legacyNavigation.includes(page),
      );
      if (
        mediaWasPreviouslyUnavailable &&
        group !== "doorknocker" &&
        !effective.includes("Media")
      ) {
        const generateIndex = effective.indexOf("Generate");
        effective.splice(
          generateIndex < 0 ? effective.length : generateIndex,
          0,
          "Media",
        );
      }
      if (!effective.includes("Settings")) effective.push("Settings");
      return [group, effective];
    }),
  ) as BusinessConfig["roleNavigation"];
  const savedPermissions = saved.data.role_permissions || {};
  const rolePermissions = Object.fromEntries(
    workspaceGroups.map((group) => [
      group,
      (savedPermissions[
        group
      ] as BusinessConfig["rolePermissions"][typeof group]) ||
        defaults.rolePermissions[group],
    ]),
  ) as BusinessConfig["rolePermissions"];
  const modules = {
    ...defaults.modules,
    ...(saved.data.modules || {}),
  };
  return businessConfigSchema.parse({
    savedAt: saved.data.updated_at,
    profile: { ...defaults.profile, ...saved.data.profile },
    features: {
      ...featuresFromModules(
        { ...defaults.features, ...saved.data.features },
        modules,
      ),
      agreements: premiumAgreementEnabled(organizationId),
      twilio: twilioConnected,
    },
    modules,
    compliance: { ...defaults.compliance, ...saved.data.compliance },
    regional: { ...defaults.regional, ...saved.data.regional },
    customFields: { ...defaults.customFields, ...saved.data.custom_fields },
    portal: { ...defaults.portal, ...saved.data.portal },
    projectTypes: { ...defaults.projectTypes, ...saved.data.project_types },
    legalDocuments: {
      ...defaults.legalDocuments,
      ...saved.data.legal_documents,
    },
    communications: {
      ...defaults.communications,
      ...saved.data.communications,
    },
    quotePreferences: {
      ...defaults.quotePreferences,
      ...saved.data.quote_preferences,
    },
    navigation: navigationFromRoles(roleNavigation),
    roleNavigation,
    rolePermissions,
  });
}

export async function saveBusinessConfig(
  user: WorkspaceUser,
  input: BusinessConfig,
) {
  const config = businessConfigSchema.parse(input);
  config.navigation = navigationFromRoles(config.roleNavigation);
  // Owners are the recovery role and must never be locked out by a malformed
  // or overly restrictive permission edit.
  config.rolePermissions.owner = defaultRolePermissions().owner;
  // The current Premium MSA execution path remains tenant-restricted. The
  // separate agreement module activates the organization's own library.
  config.features.agreements = premiumAgreementEnabled(user.organizationId);
  config.features = featuresFromModules(config.features, config.modules);
  config.features.twilio = await hasTwilioConnection(user.organizationId);
  const row = {
    organization_id: user.organizationId,
    version: 1,
    profile: config.profile,
    features: config.features,
    modules: config.modules,
    compliance: config.compliance,
    regional: config.regional,
    quote_preferences: config.quotePreferences,
    communications: config.communications,
    portal: config.portal,
    custom_fields: config.customFields,
    project_types: config.projectTypes,
    legal_documents: config.legalDocuments,
    navigation: config.navigation,
    role_navigation: config.roleNavigation,
    role_permissions: config.rolePermissions,
    updated_by: user.id,
    updated_at: new Date().toISOString(),
  };
  // Do not allow concurrent saves of unrelated domains to restore stale legal
  // terms or permissions. The timestamp comes from the authenticated read.
  const table = supabaseAdmin().from("remodel_business_config");
  const write = config.savedAt
    ? table
        .update(row)
        .eq("organization_id", user.organizationId)
        .eq("updated_at", config.savedAt)
    : table.insert(row);
  const { error, data } = await write.select("updated_at").maybeSingle();
  if (error && error.code !== "23505") throw error;
  if (!data)
    throw new HttpError(
      409,
      "Another update was saved. Refresh settings and review the latest values before saving.",
    );
  return { ...config, savedAt: data.updated_at as string };
}
