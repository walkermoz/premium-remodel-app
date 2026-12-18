import { z } from "zod";
import {
  businessConfigSchema,
  type BusinessConfig,
  type OrganizationCapability,
} from "./business-config-schema";

/** Compatibility feature flags mirror the canonical module settings on reads and writes. */
export function featuresFromModules(
  features: BusinessConfig["features"],
  modules: BusinessConfig["modules"],
): BusinessConfig["features"] {
  return {
    ...features,
    priceBook: modules.priceBook,
    payments: modules.payments,
    doorKnocking: modules.doorKnocking,
    imageGeneration: modules.imageGeneration,
    media: modules.media,
  };
}

/** Merge raw fields before validation so Zod defaults cannot erase saved siblings. */
export function mergeBusinessConfigPatch(
  current: BusinessConfig,
  input: unknown,
) {
  const patch = z.record(z.string(), z.unknown()).parse(input);
  const sections = Object.fromEntries(
    Object.entries(patch).map(([key, value]) => {
      const prior = current[key as keyof BusinessConfig];
      return [
        key,
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        prior &&
        typeof prior === "object" &&
        !Array.isArray(prior)
          ? { ...prior, ...value }
          : value,
      ];
    }),
  );
  return businessConfigSchema.parse({ ...current, ...sections });
}

export function businessConfigUpdateCapabilities(
  current: BusinessConfig,
  next: BusinessConfig,
): OrganizationCapability[] {
  const changed = (a: unknown, b: unknown) =>
    JSON.stringify(a) !== JSON.stringify(b);
  const branding = (profile: BusinessConfig["profile"]) => ({
    logoUrl: profile.logoUrl,
    logoDarkUrl: profile.logoDarkUrl,
    logoMarkUrl: profile.logoMarkUrl,
    bannerUrl: profile.bannerUrl,
  });
  const identity = (profile: BusinessConfig["profile"]) => ({
    name: profile.name,
    website: profile.website,
    email: profile.email,
    phone: profile.phone,
    addressPriority: profile.addressPriority,
  });
  const required: OrganizationCapability[] = [];
  if (changed(branding(current.profile), branding(next.profile)))
    required.push("branding.manage");
  if (
    changed(identity(current.profile), identity(next.profile)) ||
    changed(current.features, next.features) ||
    changed(current.modules, next.modules) ||
    changed(current.regional, next.regional) ||
    changed(current.communications, next.communications) ||
    changed(current.quotePreferences, next.quotePreferences)
  )
    required.push("business.manage");
  if (changed(current.compliance, next.compliance))
    required.push("compliance.manage");
  if (
    changed(current.roleNavigation, next.roleNavigation) ||
    changed(current.rolePermissions, next.rolePermissions)
  )
    required.push("permissions.manage");
  return required;
}
