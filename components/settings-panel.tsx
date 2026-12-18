"use client";
import { useCallback, useEffect, useState } from "react";
import { LockKeyhole, Search } from "lucide-react";
import type { User, WorkspaceAlert } from "@/lib/types";
import type { BusinessConfig } from "@/lib/business-config";
import {
  organizationCapabilities,
  type OrganizationCapability,
} from "@/lib/business-config-schema";
import {
  availableSettingsSections,
  matchesSettingsSearch,
  resolveSettingsSection,
  type SettingsSection,
} from "@/lib/settings-navigation";
import WebsiteSourcesSettings from "./website-sources-settings";
import BusinessSettings, { type BusinessTab } from "./business-settings";
import GenerationSettings from "./generation-settings";
import { AppearanceSettings } from "./theme-controls";
import { InstallAppPanel } from "./pwa-install";
import TwilioSettings from "./twilio-settings";
import WorkspaceAlertSettings from "./workspace-alert-settings";
import WorkspaceHistorySettings from "./workspace-history-settings";
import GoogleCalendarSettings from "./google-calendar-settings";
import GoogleMailSettings from "./google-mail-settings";
import GoogleBusinessSettings from "./google-business-settings";
import ApiKeysSettings from "./api-keys-settings";
import BusinessOnboarding from "./business-onboarding";
import OrganizationSecretsSettings from "./organization-secrets-settings";
import AgreementTemplatesSettings from "./agreement-templates-settings";
import StripePaymentSettings from "./stripe-payment-settings";
import OrganizationLifecycleSettings from "./organization-lifecycle-settings";

const businessEditors: Partial<Record<SettingsSection, BusinessTab>> = {
  company: "details",
  portal: "portal",
  fields: "fields",
  brand: "brand",
  communications: "communications",
  quotes: "quotes",
  modules: "modules",
  compliance: "compliance",
  access: "access",
};

export default function SettingsPanel({
  user,
  config,
  demo,
  alerts,
  onSaveAlert,
  onRemoveAlert,
}: {
  user: User;
  config: BusinessConfig;
  demo: boolean;
  alerts: WorkspaceAlert[];
  onSaveAlert: (
    data: Record<string, unknown>,
    existing?: WorkspaceAlert,
  ) => Promise<unknown>;
  onRemoveAlert: (alert: WorkspaceAlert) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((next: boolean) => setDirty(next), []);
  const sections = availableSettingsSections(config, user.group);
  const [section, setSection] = useState<SettingsSection>(
    sections[0]?.id || "account",
  );
  const current = sections.find((item) => item.id === section) || sections[0];
  const visibleSection = current.id;
  const hasCapability = (capability: OrganizationCapability) =>
    user.group === "owner" ||
    config.rolePermissions[user.group].includes(capability);
  const businessTab =
    visibleSection === "paperwork" && config.features.agreements
      ? "legal"
      : businessEditors[visibleSection];
  const searchResults = sections.filter((item) =>
    matchesSettingsSearch(item, query),
  );
  function selectSection(next: SettingsSection) {
    setSection(next);
    setQuery("");
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}#${next}`,
    );
  }
  useEffect(() => {
    const selectHash = () => {
      const requested = resolveSettingsSection(window.location.hash);
      if (
        requested &&
        availableSettingsSections(config, user.group).some(
          (item) => item.id === requested,
        )
      )
        setSection(requested);
    };
    selectHash();
    window.addEventListener("hashchange", selectHash);
    return () => window.removeEventListener("hashchange", selectHash);
  }, [config, user.group]);
  function navigationGroup(group: string) {
    const items = searchResults.filter((item) => item.group === group);
    return items.length ? (
      <div className="settings-nav-group" key={group}>
        <span className="settings-nav-group-label">{group}</span>
        {items.map((item) => (
          <button
            type="button"
            key={item.id}
            className={visibleSection === item.id ? "active" : ""}
            aria-current={visibleSection === item.id ? "page" : undefined}
            onClick={() => selectSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    ) : null;
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            Settings<span className="heading-dot">.</span>
          </h1>
          <p>Manage your company defaults and personal preferences.</p>
        </div>
      </div>
      <div className="settings-layout">
        <aside className="settings-sidebar" aria-label="Settings navigation">
          <label className="settings-search">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Search settings</span>
            <input
              type="search"
              placeholder="Search settings"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="settings-mobile-picker">
            <label htmlFor="settings-section-select">Settings section</label>
            <select
              id="settings-section-select"
              value={visibleSection}
              onChange={(event) =>
                selectSection(event.target.value as SettingsSection)
              }
            >
              {sections.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <nav
            className={`settings-category-nav${query.trim() ? " searching" : ""}`}
            aria-label="Settings sections"
          >
            {searchResults.length === 0 && (
              <p className="footnote" role="status">
                No matching settings.
              </p>
            )}
            {["Business", "Workspace", "Personal"].map(navigationGroup)}
            {searchResults.some((item) => item.group === "Advanced") && (
              <details
                className="settings-advanced-nav"
                key={query ? "search" : visibleSection}
                open={Boolean(query) || current.group === "Advanced"}
              >
                <summary>Advanced</summary>
                {navigationGroup("Advanced")}
              </details>
            )}
          </nav>
          {dirty && (
            <p className="settings-unsaved" role="status">
              {demo
                ? "Preview changes are temporary."
                : "You have unsaved company settings."}
            </p>
          )}
        </aside>
        <section
          className="settings-content"
          aria-labelledby="settings-section-heading"
        >
          <header className="settings-content-heading">
            <span className="eyebrow">
              {current.group === "Personal" ? "ONLY YOU" : config.profile.name}
            </span>
            <h2 id="settings-section-heading">{current.label}</h2>
            <p>{current.description}</p>
          </header>
          {demo && (
            <p className="generation-note">
              Preview workspace. Changes are not saved to a business account.
            </p>
          )}
          <div hidden={!businessTab}>
            <BusinessSettings
              initial={config}
              admin
              demo={demo}
              capabilities={
                user.group === "owner"
                  ? [...organizationCapabilities]
                  : config.rolePermissions[user.group]
              }
              activeTab={businessTab || "details"}
              onDirtyChange={onDirtyChange}
            />
          </div>
          {visibleSection === "websites" && (
            <WebsiteSourcesSettings demo={demo} />
          )}
          {visibleSection === "paperwork" && (
            <AgreementTemplatesSettings demo={demo} />
          )}
          {visibleSection === "preferences" && (
            <>
              <AppearanceSettings />
              <InstallAppPanel />
            </>
          )}
          {visibleSection === "alerts" && (
            <WorkspaceAlertSettings
              alerts={alerts}
              onSave={onSaveAlert}
              onRemove={onRemoveAlert}
            />
          )}
          {visibleSection === "history" && (
            <WorkspaceHistorySettings demo={demo} />
          )}
          {visibleSection === "generation" && (
            <GenerationSettings demo={demo} admin />
          )}
          {visibleSection === "connections" && (
            <>
              <GoogleMailSettings demo={demo} />
              <GoogleBusinessSettings demo={demo} />
              <TwilioSettings demo={demo} businessName={config.profile.name} />
              {hasCapability("payments.manage") && config.modules.payments && (
                <StripePaymentSettings demo={demo} />
              )}
            </>
          )}
          {visibleSection === "developer" && (
            <>
              {hasCapability("secrets.manage") && (
                <OrganizationSecretsSettings demo={demo} />
              )}
              {hasCapability("api_keys.manage") && (
                <ApiKeysSettings demo={demo} />
              )}
            </>
          )}
          {visibleSection === "lifecycle" && user.group === "owner" && (
            <OrganizationLifecycleSettings
              demo={demo}
              organizationName={config.profile.name}
            />
          )}
          {visibleSection === "setup" && (
            <BusinessOnboarding
              config={config}
              admin
              demo={demo}
              onNavigate={(target) =>
                selectSection(resolveSettingsSection(target) || "company")
              }
            />
          )}
          {visibleSection === "account" && (
            <>
              <div className="settings-section">
                <div className="settings-title">
                  <LockKeyhole size={22} />
                  <div>
                    <h2>Account security</h2>
                    <p>{user.email}</p>
                  </div>
                </div>
                <form
                  className="settings-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setMessage("");
                    setError(false);
                    if (demo) {
                      setError(true);
                      setMessage(
                        "Password changes are available in your real workspace.",
                      );
                      return;
                    }
                    setBusy(true);
                    const form = e.currentTarget;
                    try {
                      const fields = Object.fromEntries(new FormData(form));
                      if (fields.password !== fields.confirm)
                        throw new Error("The new passwords do not match.");
                      const response = await fetch("/api/auth", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "password", ...fields }),
                      });
                      const data = await response.json();
                      if (!response.ok) throw new Error(data.error);
                      setMessage(
                        "Password updated. Other sessions have been signed out.",
                      );
                      form.reset();
                    } catch (err) {
                      setError(true);
                      setMessage(
                        err instanceof Error
                          ? err.message
                          : "Could not update password.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <label>
                    Current password
                    <input
                      type="password"
                      name="current"
                      autoComplete="current-password"
                      required
                      maxLength={128}
                    />
                  </label>
                  <div className="form-grid">
                    <label>
                      New password
                      <input
                        type="password"
                        name="password"
                        autoComplete="new-password"
                        required
                        minLength={12}
                        maxLength={128}
                        placeholder="At least 12 characters"
                      />
                    </label>
                    <label>
                      Confirm new password
                      <input
                        type="password"
                        name="confirm"
                        autoComplete="new-password"
                        required
                        minLength={12}
                        maxLength={128}
                      />
                    </label>
                  </div>
                  {message && (
                    <div
                      className={error ? "alert" : "success-note"}
                      role="status"
                    >
                      {message}
                    </div>
                  )}
                  <button className="button primary" disabled={busy}>
                    {busy ? "Updating…" : "Update password"}
                  </button>
                </form>
              </div>
              <GoogleCalendarSettings demo={demo} />
            </>
          )}
        </section>
      </div>
    </>
  );
}
