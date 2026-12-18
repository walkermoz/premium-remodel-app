import { expect, test } from "@playwright/test";
import {
  appendPlainSignature,
  communicationsSettingsSchema,
  leadWorkflowTemplate,
  plainSignatureFallback,
  premiumCommunicationsDefaults,
  renderCommunicationTemplate,
  resolveLeadWorkflowMessage,
} from "../lib/communications-settings";
import {
  renderBusinessEmail,
  renderLeadAcknowledgement,
  renderQuoteEmail,
} from "../lib/email-template";
import { renderMarketingMessage } from "../lib/marketing-message";
import { marketingRawMessage } from "../lib/marketing-mime";
import { websiteLeadWorkflowSeed } from "../lib/workflows/seeds";
import {
  businessConfigSchema,
  defaultRoleNavigation,
  defaultRolePermissions,
} from "../lib/business-config-schema";
import {
  mergeBusinessConfigPatch,
  businessConfigUpdateCapabilities,
  featuresFromModules,
} from "../lib/business-config-update";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import path from "node:path";

test("the communications migration persists separate organization JSON and rejects non-object settings", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create table public.remodel_business_config (organization_id text primary key);",
    );
    await db.exec(
      await readFile(
        path.join(
          process.cwd(),
          "supabase/migrations/202612180001_communications_settings.sql",
        ),
        "utf8",
      ),
    );
    for (const [index, business] of businesses.entries()) {
      const settings = communicationsSettingsSchema.parse({
        plainSignature: `Owner · ${business.name}`,
        defaultEmailFormat: index === 0 ? "text" : "branded",
      });
      await db.query(
        "insert into public.remodel_business_config (organization_id, communications) values ($1, $2::jsonb)",
        [business.email, JSON.stringify(settings)],
      );
    }
    for (const [index, business] of businesses.entries()) {
      const result = await db.query<{
        communications: { plainSignature: string; defaultEmailFormat: string };
      }>(
        "select communications from public.remodel_business_config where organization_id = $1",
        [business.email],
      );
      expect(result.rows[0].communications.plainSignature).toBe(
        `Owner · ${business.name}`,
      );
      expect(result.rows[0].communications.defaultEmailFormat).toBe(
        index === 0 ? "text" : "branded",
      );
    }
    await expect(
      db.query(
        "update public.remodel_business_config set communications = '[]'::jsonb",
      ),
    ).rejects.toThrow();
  } finally {
    await db.close();
  }
});

const businesses = [
  {
    name: "Acme Plumbing",
    website: "https://acme.example",
    email: "team@acme.example",
    phone: "2025550111",
  },
  {
    name: "Cedar Electric",
    website: "https://cedar.example",
    email: "office@cedar.example",
    phone: "3035550122",
  },
];

test("sparse API patches retain saved sibling settings and require the changed section's permission", () => {
  const current = businessConfigSchema.parse({
    profile: businesses[0],
    features: {},
    modules: {},
    compliance: {},
    regional: { timezone: "UTC" },
    quotePreferences: {},
    communications: {
      defaultEmailFormat: "text",
      quoteSubjectTemplate: "Acme quote {{quote.name}}",
      quoteBodyTemplate: "Custom Acme message",
      plainSignature: "Previous",
    },
    navigation: ["Settings"],
    roleNavigation: defaultRoleNavigation(),
    rolePermissions: defaultRolePermissions(),
  });
  const changed = mergeBusinessConfigPatch(current, {
    communications: { plainSignature: "New signature" },
  });
  expect(changed.communications).toEqual({
    ...current.communications,
    plainSignature: "New signature",
  });
  expect(changed.profile).toEqual(current.profile);
  expect(businessConfigUpdateCapabilities(current, changed)).toEqual([
    "business.manage",
  ]);
  const branded = mergeBusinessConfigPatch(current, {
    profile: { logoUrl: "https://acme.example/new.png" },
  });
  expect(branded.profile.name).toBe(current.profile.name);
  expect(businessConfigUpdateCapabilities(current, branded)).toEqual([
    "branding.manage",
  ]);
  expect(
    businessConfigUpdateCapabilities(
      current,
      mergeBusinessConfigPatch(current, {
        profile: { name: "Renamed company" },
      }),
    ),
  ).toEqual(["business.manage"]);
  expect(
    businessConfigUpdateCapabilities(
      current,
      mergeBusinessConfigPatch(current, {
        compliance: { legalName: "Acme LLC" },
      }),
    ),
  ).toEqual(["compliance.manage"]);
  expect(mergeBusinessConfigPatch(current, {})).toEqual(current);
  const stale = {
    ...current.features,
    priceBook: true,
    payments: true,
    media: true,
    doorKnocking: true,
    imageGeneration: true,
    agreements: true,
    twilio: true,
  };
  const modules = {
    ...current.modules,
    priceBook: false,
    payments: false,
    media: false,
    doorKnocking: false,
    imageGeneration: false,
  };
  expect(featuresFromModules(stale, modules)).toEqual({
    ...stale,
    priceBook: false,
    payments: false,
    media: false,
    doorKnocking: false,
    imageGeneration: false,
  });
  expect(() =>
    mergeBusinessConfigPatch(current, {
      communications: { defaultEmailFormat: "unknown" },
    }),
  ).toThrow();
});

test("organization templates render independent business values, including quoted HTML as text", () => {
  for (const [index, business] of businesses.entries()) {
    const settings = communicationsSettingsSchema.parse({
      leadSubjectTemplate: "Thanks from {{business.name}}",
      leadBodyTemplate:
        "Hello {{customer.name}}; {{business.name}} received {{project.type}}.",
    });
    const rendered = renderLeadAcknowledgement({
      firstName: "Robin",
      customerName: "Robin <script>alert(1)</script>",
      project: "repair",
      business,
      communications: settings,
      logoSrc: "",
    });
    expect(rendered.text).toContain(`${business.name} received repair`);
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).not.toContain("<script>");
    for (const forbidden of [
      businesses[1 - index].name,
      "Premium Remodel",
      "premiumremodel.com",
      "Matthew Magner",
      "454-4012",
    ])
      expect(rendered.html + rendered.text).not.toContain(forbidden);
    expect(rendered.text).toContain(business.email);
  }
});

test("plain quote and paperwork include configured signature and secure portal action", () => {
  for (const business of businesses) {
    const settings = communicationsSettingsSchema.parse({
      defaultEmailFormat: "text",
      plainSignature: `Jordan\nOwner · ${business.name}`,
    });
    const quote = renderQuoteEmail({
      message: "Your project is ready.",
      portalUrl: `${business.website}/client/private`,
      business,
      communications: settings,
    });
    const paperwork = renderBusinessEmail({
      title: "Agreement",
      preheader: "Agreement",
      message: "Please sign.",
      business,
      emailFormat: settings.defaultEmailFormat,
      plainSignature: settings.plainSignature,
      action: {
        label: "Open paperwork",
        url: `${business.website}/paperwork/private`,
      },
    });
    for (const rendered of [quote, paperwork]) {
      expect(rendered.text).toContain(settings.plainSignature);
      expect(rendered.html).not.toContain("cid:servicebuddy-business-logo");
      expect(rendered.text).toContain(business.website);
    }
    expect(quote.text).toContain("/client/private");
    expect(paperwork.text).toContain("/paperwork/private");
  }
});

test("paperwork invitations address the actual signer without claiming they are the customer", () => {
  const settings = communicationsSettingsSchema.parse({
    paperworkBodyTemplate:
      "Hello {{recipient.firstName}}, {{paperwork.name}} is ready for {{recipient.name}} from {{business.name}}.",
  });
  for (const recipient of ["Casey Customer", "Sam Staff", "Ellis External"]) {
    const message = renderCommunicationTemplate(
      settings.paperworkBodyTemplate,
      {
        "business.name": "Acme Plumbing",
        "recipient.name": recipient,
        "recipient.firstName": recipient.split(" ")[0],
        "paperwork.name": "Project agreement",
      },
    );
    expect(message).toBe(
      `Hello ${recipient.split(" ")[0]}, Project agreement is ready for ${recipient} from Acme Plumbing.`,
    );
    expect(message).not.toContain("{{");
  }
  expect(
    communicationsSettingsSchema.safeParse({
      paperworkBodyTemplate: "{{customer.name}}",
    }).success,
  ).toBe(false);
  expect(
    communicationsSettingsSchema.safeParse({
      quoteBodyTemplate: "{{recipient.name}}",
    }).success,
  ).toBe(false);
  expect(
    communicationsSettingsSchema.safeParse({
      leadBodyTemplate: "{{recipient.name}}",
    }).success,
  ).toBe(false);
});

test("Gmail signature wins; plain fallback survives both preview and delivered MIME without duplicate closing", () => {
  const body = "Dear Company,\n\nCan we talk?\n\nThanks,\nMatthew Magner";
  const gmail = { html: "<b>Gmail signature</b>", text: "Gmail signature" };
  expect(plainSignatureFallback(gmail, "Fallback")).toEqual(gmail);
  const signature = plainSignatureFallback(
    { html: "", text: "" },
    "Configured office signature",
  );
  const input = {
    sender: businesses[0].email,
    recipient: "client@example.com",
    businessName: businesses[0].name,
    subject: "Hello",
    body,
    website: businesses[0].website,
    phone: businesses[0].phone,
    emailFormat: "text" as const,
    signature,
  };
  const rendered = renderMarketingMessage(input);
  expect(rendered.text).toContain("Thanks,\nMatthew Magner");
  expect(rendered.text).toContain("Configured office signature");
  expect(appendPlainSignature(rendered.text, signature.text)).toBe(
    rendered.text,
  );
  const rich = renderMarketingMessage({
    ...input,
    signature: { html: "<b>Matthew Magner</b>", text: "Matthew Magner" },
  });
  expect(rich.text).toBe(body);
  expect(rich.html.match(/Matthew Magner/g)).toHaveLength(1);
  expect(rich.html).toContain("Thanks,");
  expect(rich.html).toContain("<b>Matthew Magner</b>");
  const mime = Buffer.from(
    marketingRawMessage({
      ...input,
      unsubscribeUrl: "https://example.com/unsubscribe",
    }),
    "base64url",
  ).toString();
  const payload = Buffer.from(
    mime.split("\r\n\r\n")[1].trim(),
    "base64",
  ).toString();
  expect(payload).toBe(rendered.text);
});

test("purpose validation rejects wrong or broken variables and header injection", () => {
  for (const field of ["leadBodyTemplate", "paperworkBodyTemplate"]) {
    expect(
      communicationsSettingsSchema.safeParse({ [field]: "{{quote.name}}" })
        .success,
    ).toBe(false);
    expect(
      communicationsSettingsSchema.safeParse({ [field]: "{{customer.name" })
        .success,
    ).toBe(false);
  }
  expect(
    communicationsSettingsSchema.safeParse({
      quoteSubjectTemplate: "Hello\nBcc: attacker@example.com",
    }).success,
  ).toBe(false);
  expect(
    renderCommunicationTemplate("{{customer.name}}", {
      "customer.name": "{{business.name}}",
    }),
  ).toBe("{{business.name}}");
});

test("new workflow seeds inherit company defaults while retaining per-action editable snapshots", () => {
  const settings = communicationsSettingsSchema.parse({
    defaultEmailFormat: "text",
    leadSubjectTemplate: "Reply from {{business.name}}",
    leadBodyTemplate: "Hello {{customer.firstName}} about {{project.type}}",
    leadSmsTemplate:
      "{{business.name}} received {{project.type}}. STOP to opt out.",
  });
  const seed = websiteLeadWorkflowSeed({
    communications: settings,
    teamNotificationMode: "disabled_custom_https",
  });
  const email = seed.graph.nodes.find(
    (node) => node.id === "confirmation-email",
  )!;
  const sms = seed.graph.nodes.find((node) => node.id === "confirmation-sms")!;
  expect(email.config.subject).toBe("Reply from {{organization.name}}");
  expect(email.config.body).toBe(
    "Hello {{event.payload.firstName}} about {{event.payload.project}}",
  );
  expect(email.config.presentation).toBe("plain");
  expect(sms.config.body).toBe(leadWorkflowTemplate(settings.leadSmsTemplate));
  settings.leadBodyTemplate = "Changed later";
  expect(email.config.body).not.toBe(settings.leadBodyTemplate);
  const changed = {
    ...settings,
    leadSubjectTemplate: "New subject {{business.name}}",
    leadBodyTemplate: "Current {{customer.name}}",
    leadSmsTemplate: "New text {{business.name}}",
  };
  expect(resolveLeadWorkflowMessage(email, changed, "email").body).toBe(
    "Current {{event.payload.name}}",
  );
  expect(resolveLeadWorkflowMessage(sms, changed, "sms").body).toBe(
    "New text {{organization.name}}",
  );
  const custom = {
    ...email,
    config: { ...email.config, body: "My custom saved email" },
  };
  expect(resolveLeadWorkflowMessage(custom, changed, "email").body).toBe(
    "My custom saved email",
  );
  const generic = websiteLeadWorkflowSeed({
    compatibilityMode: "generic",
  }).graph.nodes.find((node) => node.id === "confirmation-email")!;
  expect(generic.config.body).not.toContain("remodel");
  const oldSaved = {
    ...generic,
    config: {
      ...generic.config,
      templateSource: undefined,
      templateDefaults: undefined,
    },
  };
  expect(resolveLeadWorkflowMessage(oldSaved, changed, "email").subject).toBe(
    "New subject {{organization.name}}",
  );
  expect(
    resolveLeadWorkflowMessage(
      { ...oldSaved, config: { ...oldSaved.config, templateSource: "custom" } },
      changed,
      "email",
    ).usesBusinessDefaults,
  ).toBe(false);
  expect(premiumCommunicationsDefaults.leadSubjectTemplate).toBe(
    "We received your remodel request",
  );
});
