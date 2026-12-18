import { expect, test } from "@playwright/test";
import {
  businessConfigSchema,
  defaultRoleNavigation,
  defaultRolePermissions,
} from "../lib/business-config-schema";
import {
  availableSettingsSections,
  matchesSettingsSearch,
  resolveSettingsSection,
} from "../lib/settings-navigation";

export function settingsFixture() {
  return businessConfigSchema.parse({
    profile: {
      name: "Cedar Home Services",
      logoUrl: "",
      email: "office@example.com",
    },
    features: {},
    modules: { agreements: true },
    compliance: {},
    regional: { timezone: "America/Chicago" },
    quotePreferences: {},
    navigation: defaultRoleNavigation().owner,
    roleNavigation: defaultRoleNavigation(),
    rolePermissions: defaultRolePermissions(),
  });
}

test("settings navigation separates business, personal, and advanced configuration", () => {
  const config = settingsFixture();
  const owner = availableSettingsSections(config, "owner");
  expect(owner[0].id).toBe("company");
  expect(owner.find((section) => section.id === "setup")?.group).toBe(
    "Advanced",
  );
  expect(owner.find((section) => section.id === "account")?.group).toBe(
    "Personal",
  );
  expect(owner.find((section) => section.id === "developer")?.group).toBe(
    "Advanced",
  );
  expect(
    availableSettingsSections(config, "crew").map((section) => section.id),
  ).toEqual(["account", "preferences"]);
  config.modules.agreements = false;
  expect(
    availableSettingsSections(config, "owner").some(
      (section) => section.id === "paperwork",
    ),
  ).toBe(false);
});

test("each administrative capability exposes its actual editor without a connections dependency", () => {
  const config = settingsFixture();
  config.rolePermissions.office = [
    "api_keys.manage",
    "alerts.manage",
    "permissions.manage",
  ];
  expect(
    availableSettingsSections(config, "office").map((section) => section.id),
  ).toEqual(["access", "account", "preferences", "alerts", "developer"]);
  config.rolePermissions.office = ["quote_flows.manage"];
  expect(
    availableSettingsSections(config, "office").map((section) => section.id),
  ).toEqual(["account", "preferences"]);
});

test("settings search and old bookmarks resolve existing editors", () => {
  const sections = availableSettingsSections(settingsFixture(), "owner");
  expect(
    sections
      .filter((section) => matchesSettingsSearch(section, "plain signature"))
      .map((section) => section.id),
  ).toEqual(["communications"]);
  expect(resolveSettingsSection("#business")).toBe("company");
  expect(resolveSettingsSection("#workspace")).toBe("preferences");
  expect(resolveSettingsSection("#connection-google-calendar")).toBe("account");
  expect(resolveSettingsSection("#made-up-setting")).toBeUndefined();
});
