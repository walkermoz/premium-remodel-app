import {
  interpolateWorkflowText,
  interpolateWorkflowJson,
} from "../lib/workflows/conditions";
import type { WorkflowContext } from "../lib/workflows/schema";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  businessConfigSchema,
  defaultRoleNavigation,
  defaultRolePermissions,
} from "../lib/business-config-schema";
import {
  businessConfigUpdateCapabilities,
  mergeBusinessConfigPatch,
  invalidBrandChange,
  versionLegalChanges,
} from "../lib/business-config-update";
import { defaultLegalDocumentSettings } from "../lib/legal-document-settings";
import { portalDefaults, portalSectionEnabled } from "../lib/portal-settings";
import { publicScheduleItems } from "../lib/portal-schedule";
import {
  combinedPaymentSchedule,
  importedQuoteSchema,
} from "../lib/quote-import";
import { attachAgreementPdf } from "../lib/agreement-email-attachment";
import { appInstallMessageForBusiness } from "../lib/install-link";
import {
  websiteLeadWorkflowSeed,
  smsComplianceWorkflowSeed,
} from "../lib/workflows/seeds";
import { buildDiscordLeadMessage } from "../lib/discord-leads";
import { renderCommunicationTemplate } from "../lib/communications-settings";
import { sanitizeOrganizationExportValue } from "../lib/organization-export-sanitizer";

function fixture(original = false) {
  return businessConfigSchema.parse({
    profile: { name: "West Coast Electrical" },
    features: { agreements: original },
    modules: { agreements: true },
    regional: { timezone: "America/Los_Angeles" },
    compliance: {},
    quotePreferences: {},
    navigation: ["Settings"],
    roleNavigation: defaultRoleNavigation(),
    rolePermissions: defaultRolePermissions(),
    legalDocuments: defaultLegalDocumentSettings(original),
  });
}

test("schedule strips non-customer fields and enforces task, archive and notes visibility before rendering", () => {
  const common = {
    id: crypto.randomUUID(),
    dueDate: "2026-12-18",
    status: "To do",
    contractorId: "private",
    assignedUserId: "private",
    estimate: 150,
    description: "Notes",
    details: "Scope",
  };
  const row = (kind: string, title: string, extra = {}) => ({
    kind,
    data: { ...common, title, ...extra },
  });
  const rows = [
    row("task", "A"),
    row("task", "B", { customerVisible: true }),
    row("task", "C", { customerVisible: false }),
    row("scope", "D"),
    row("scope", "E", { archived: true }),
    row("scope", "F", { customerVisible: false }),
    row("other", "G"),
  ];
  const all = publicScheduleItems(rows, portalDefaults);
  expect(all.map((r) => r.title)).toEqual(["A", "B", "D"]);
  expect(all.map((r) => r.description)).toEqual(["Notes", "Notes", "Scope"]);
  const limited = publicScheduleItems(rows, {
    ...portalDefaults,
    tasks: "shared",
    descriptions: false,
  });
  expect(limited.map((r) => r.title)).toEqual(["B", "D"]);
  expect(JSON.stringify(limited)).not.toMatch(
    /private|Notes|Scope|estimate|customerVisible/,
  );
  expect(
    publicScheduleItems(rows, { ...portalDefaults, tasks: "none" }).map(
      (r) => r.title,
    ),
  ).toEqual(["D"]);
  expect(
    publicScheduleItems(rows, { ...portalDefaults, schedule: false }),
  ).toEqual([]);
});

test("direct URLs respect portal policy, approval and wallet availability while preserving paperwork", () => {
  const off = {
    ...portalDefaults,
    requests: false,
    wallet: false,
    invoices: false,
    schedule: false,
  };
  for (const view of [
    "requests",
    "new-request",
    "wallet",
    "invoices",
    "schedule",
  ]) {
    expect(portalSectionEnabled(view, off, true, true)).toBe(false);
    expect(portalSectionEnabled(view, portalDefaults, true, true)).toBe(true);
  }
  expect(portalSectionEnabled("schedule", portalDefaults, false, true)).toBe(
    false,
  );
  expect(portalSectionEnabled("wallet", portalDefaults, true, false)).toBe(
    false,
  );
  for (const view of ["quotes", "paperwork", "contact"])
    expect(portalSectionEnabled(view, off, false, false)).toBe(true);
});

test("tenant preferences and legal defaults persist independently across businesses", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create table public.remodel_business_config (organization_id text primary key);",
    );
    await db.exec(
      await readFile(
        "supabase/migrations/202612180003_business_preferences.sql",
        "utf8",
      ),
    );
    await db.exec(
      "insert into public.remodel_business_config(organization_id) values ('one'),('two');",
    );
    const settings = fixture(true);
    await db.query(
      "update public.remodel_business_config set legal_documents=$1::jsonb, portal=$2::jsonb,project_types=$3::jsonb, custom_fields=$4::jsonb where organization_id='one'",
      [
        JSON.stringify(settings.legalDocuments),
        '{"requests":false}',
        '{"options":["Roofing"],"defaultType":"Roofing"}',
        '{"fields":[]}',
      ],
    );
    const result = await db.query(
      "select * from public.remodel_business_config order by organization_id",
    );
    expect(result.rows[0]).toMatchObject({
      legal_documents: settings.legalDocuments,
      portal: { requests: false },
      project_types: { defaultType: "Roofing" },
      custom_fields: { fields: [] },
    });
    expect(result.rows[1]).toMatchObject({
      legal_documents: {},
      portal: {},
      project_types: {},
      custom_fields: {},
    });
    await expect(
      db.exec("update public.remodel_business_config set portal='[]'::jsonb"),
    ).rejects.toThrow();
  } finally {
    await db.close();
  }
});

test("permissions, stale contract changes, neutral branding and sparse settings updates", () => {
  const current = fixture();
  expect(current.profile.logoUrl).toBe("");
  const next = mergeBusinessConfigPatch(current, {
    portal: { workingHours: "Tue–Thu" },
    projectTypes: { options: ["Heating"], defaultType: "Heating" },
  });
  expect(next.portal.requests).toBe(true);
  expect(businessConfigUpdateCapabilities(current, next)).toEqual([
    "business.manage",
  ]);
  expect(
    invalidBrandChange(
      current,
      mergeBusinessConfigPatch(current, {
        profile: { logoUrl: "https://example.org/image.png" },
      }),
    ),
  ).toBe(true);
  expect(
    invalidBrandChange(
      current,
      mergeBusinessConfigPatch(current, {
        profile: { logoUrl: "/api/business-logo" },
      }),
    ),
  ).toBe(false);
  const original = fixture(true);
  const edited = mergeBusinessConfigPatch(original, {
    legalDocuments: { invoice: { numberPrefix: "B-" } },
  });
  expect(businessConfigUpdateCapabilities(original, edited)).toEqual([
    "agreements.manage",
  ]);
  expect(versionLegalChanges(current, edited)).toContain("does not support");
  expect(versionLegalChanges(original, edited)).toBeUndefined();
  expect(edited.legalDocuments.msa?.revision).toBe(2);
  expect(original.legalDocuments.msa?.revision).toBe(1);
  expect(versionLegalChanges(edited, original)).toContain("Reload");
  expect(
    sanitizeOrganizationExportValue({
      origin: "example.com",
      verification_token: "hidden",
    }),
  ).toEqual({ origin: "example.com" });
});

test("quote imports combine only matching schedules, using the configured locale and actual source percentages", () => {
  const draft = importedQuoteSchema.parse({
    fileName: "a",
    name: "A",
    client: "A",
    address: "",
    description: "",
    quoteNotes: "60% Approval: $600.00\n40% Completion: $400.00",
    expectedTotal: 1000,
    rows: [{ title: "Job", amount: 1000, sectionName: "Job" }],
  });
  const regional = { locale: "de-DE", currency: "USD" };
  expect(combinedPaymentSchedule([draft, draft], regional)).toContain(
    "60% Approval: 1.200,00",
  );
  expect(
    combinedPaymentSchedule(
      [
        draft,
        { ...draft, quoteNotes: "60% Other: $600\n40% Completion: $400" },
      ],
      regional,
    ),
  ).toBe("");
});

test("branded and plain agreement email retain their content and the exact attached signed PDF", () => {
  for (const type of ["text/plain", "multipart/related"]) {
    const raw = Buffer.from(
      "From: Company <mail@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: " +
        type +
        "\r\n\r\nMessage\r\n",
    ).toString("base64url");
    const pdf = Buffer.from("%PDF-1.7\nSigned");
    const decoded = Buffer.from(
      attachAgreementPdf(raw, pdf),
      "base64url",
    ).toString();
    expect(decoded).toContain("multipart/mixed");
    expect(decoded).toContain("Content-Type: " + type);
    expect(decoded).toContain(pdf.toString("base64"));
    expect(decoded).toContain('attachment; filename="Signed-agreement.pdf"');
  }
});

test("install links, workflow start zones, Discord labels and portal email read the selected business", () => {
  const config = fixture();
  const timezone = config.regional.timezone;
  const name = config.profile.name;
  expect(
    appInstallMessageForBusiness(name, "https://office.example.com/path"),
  ).toContain("West Coast Electrical app: https://office.example.com\n");
  expect(websiteLeadWorkflowSeed({ timezone }).settings.timezone).toBe(
    timezone,
  );
  expect(smsComplianceWorkflowSeed(timezone).settings.timezone).toBe(timezone);
  expect(buildDiscordLeadMessage({}, new Date(), name).username).toBe(
    name + " Bot",
  );
  expect(
    renderCommunicationTemplate(config.communications.portalSubjectTemplate, {
      "business.name": name,
    }),
  ).toContain(name);
  expect(() =>
    mergeBusinessConfigPatch(config, {
      communications: { portalBodyTemplate: "{{customer.name}}" },
    }),
  ).toThrow();
});

test("workflow variable and webhook substitutions omit internal fields even when passing whole records", () => {
  const contact = {
    name: "Customer",
    customFieldValues: { foo: "staff only" },
  };
  const context = {
    contact,
    outputs: { lookup: { record: contact } },
  } as unknown as WorkflowContext;
  expect(
    interpolateWorkflowText("{{contact.customFieldValues.foo}}", context)
      .missing,
  ).toBe(true);
  expect(interpolateWorkflowText("{{contact}}", context).value).toBe(
    '{"name":"Customer"}',
  );
  expect(
    JSON.stringify(
      interpolateWorkflowJson('{"payload":"{{outputs.lookup}}"}', context),
    ),
  ).not.toContain("staff only");
  expect(contact.customFieldValues.foo).toBe("staff only");
});
