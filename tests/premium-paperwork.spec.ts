import { test, expect, password } from "./supabase-fixture";
import { premiumPaperworkDefaults } from "@/lib/premium-paperwork-defaults";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClientEmailToken } from "@/lib/client-portal-token";
const generalTerms = JSON.parse(
  readFileSync("lib/msa-general-terms.json", "utf8"),
);
const cloud = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
const headers = { Origin: "http://localhost:3100" };
const strokes = [
  [
    [0.1, 0.5],
    [0.9, 0.5],
  ],
];
test.use({ channel: "chromium" });

test("Premium paperwork configures exactly the existing MSA and current-quote acceptance", () => {
  expect(premiumPaperworkDefaults).toHaveLength(2);
  expect(
    premiumPaperworkDefaults.map((t) => t.definition.paperwork.documentKind),
  ).toEqual(["premium_msa", "current_quote"]);
  for (const template of premiumPaperworkDefaults) {
    expect(template.definition.paperwork.autoAttach).toBe("never");
    expect(template.definition.paperwork.completion).toBe("signature");
  }
  expect(
    premiumPaperworkDefaults[0].definition.signerRoles.map(
      (role) => role.partyType,
    ),
  ).toEqual(["staff", "customer"]);
});

async function pdfText(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes) });
  const doc = await task.promise;
  let text = "";
  for (let index = 1; index <= doc.numPages; index++) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    text +=
      content.items.map((item) => ("str" in item ? item.str : "")).join(" ") +
      "\n";
  }
  await task.destroy();
  return text;
}

cloud(
  "real MSA terms and exact quote PDFs sign independently without changing quote status",
  async ({ company, page, request }) => {
    const api = page.request;
    expect(
      (await api.post("/api/paperwork/ready", { headers, data: {} })).status(),
    ).toBe(401);
    expect(
      (
        await api.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await api.post("/api/paperwork/ready", {
          headers: { Origin: "https://untrusted.example" },
          data: {},
        })
      ).status(),
    ).toBe(403);
    const created = await api.post("/api/workspace", {
      headers,
      data: {
        kind: "quote",
        data: {
          name: "Configured kitchen",
          address: "100 Temporary Test Lane",
          client: "Taylor Customer",
          clientEmail: "taylor@example.com",
          clientPhone: "",
          startDate: "",
          endDate: "",
          status: "Draft",
          description: "Current quote scope",
          category: "Kitchen",
          cover: "",
        },
      },
    });
    expect(created.status()).toBe(201);
    const quote = await created.json();
    const scope = await api.post("/api/workspace", {
      headers,
      data: {
        kind: "scope",
        data: {
          projectId: quote.id,
          title: "Cabinet installation",
          details: "Install selected cabinets",
          quantity: 1,
          unit: "job",
          estimate: 10000,
          subCost: 765432,
          materialCost: 654321,
          contractorId: "",
          status: "To do",
        },
      },
    });
    expect(scope.status()).toBe(201);
    const item = await scope.json();
    expect(
      (
        await api.post("/api/workspace", {
          headers,
          data: {
            kind: "scope",
            data: {
              ...item,
              id: undefined,
              title: "Internal scheduling instruction",
              estimate: 0,
              customerVisible: false,
            },
          },
        })
      ).status(),
    ).toBe(201);
    const customTerms = {
      exclusions: "Roof work is excluded.",
      allowances: "No material allowances are included.",
      retainage: "No separate retainage applies.",
      buildersRisk: "No builder’s risk insurance is required by default.",
      siteAccess: "Owner will provide access and utilities.",
      plans: "The current quote defines the scope.",
    };
    // Existing MSA defaults are trusted history, saved separately from general quote edits.
    const saved = await company.admin
      .from("remodel_records")
      .update({
        data: {
          ...quote,
          msaContractTerms: customTerms,
          msaPermitResponsibility: "No permit required",
          msaPaymentSchedule: [
            {
              id: "deposit",
              milestone: "Deposit before work begins",
              percent: 30,
            },
            { id: "final", milestone: "After final walkthrough", percent: 70 },
          ],
        },
      })
      .eq("organization_id", company.organizationId)
      .eq("id", quote.id);
    expect(saved.error).toBeNull();
    const ids: string[] = [];
    for (const template of premiumPaperworkDefaults) {
      const response = await api.post("/api/agreement-templates", {
        headers,
        data: {
          name: template.name,
          description: template.description,
          definition: template.definition,
        },
      });
      expect(response.status()).toBe(201);
      const draft = await response.json();
      ids.push(draft.id);
      expect(
        (
          await api.post(`/api/agreement-templates/${draft.id}/publish`, {
            headers,
            data: {
              revision: draft.revision,
              changeNote: "Configure existing documents",
            },
          })
        ).status(),
      ).toBe(200);
    }
    // No other organization can opt into Premium's legal agreement merely by choosing its renderer.
    expect(
      (
        await api.post("/api/agreement-packets", {
          headers,
          data: {
            templateId: ids[1],
            deliveryMode: "onsite",
            signers: [
              {
                roleId: "customer",
                name: "Taylor Customer",
                email: "taylor@example.com",
              },
            ],
          },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await api.post("/api/paperwork/ready", {
          headers,
          data: { templateId: ids[0], quoteId: quote.id },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await api.post("/api/paperwork", {
          headers,
          data: { templateId: ids[0], quoteId: quote.id },
        })
      ).status(),
    ).toBe(403);
    const marker = await company.admin
      .from("remodel_agreement_templates")
      .insert({
        organization_id: company.organizationId,
        template_key: "premium_remodel_master_services_agreement",
        name: "Master services agreement",
        source_type: "legacy_premium_msa",
        status: "published",
        content: { renderer: "legacy_premium_msa_v1" },
        fields: [],
        signer_roles: [],
      });
    expect(marker.error).toBeNull();
    const operator = await company.admin.auth.admin.createUser({
      email: company.memberEmail,
      password,
      email_confirm: true,
    });
    expect(operator.error).toBeNull();
    expect(
      (
        await company.admin.from("profiles").insert({
          organization_id: company.organizationId,
          auth_user_id: operator.data.user!.id,
          full_name: "Workspace Admin",
          email: company.memberEmail,
          role: "admin",
          active: true,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await company.admin.from("remodel_business_config").upsert(
          {
            organization_id: company.organizationId,
            role_permissions: {
              owner: [],
              admin: ["agreements.manage"],
              office: [],
              field: [],
              crew: [],
              doorknocker: [],
            },
          },
          { onConflict: "organization_id" },
        )
      ).error,
    ).toBeNull();
    expect(
      (
        await api.post("/api/auth", {
          headers,
          data: { action: "login", email: company.memberEmail, password },
        })
      ).status(),
    ).toBe(200);
    await page.goto("/?view=Settings#business");
    const library = page.getByRole("list", { name: "Agreement templates" });
    await expect(library.getByRole("listitem")).toHaveCount(2);
    await expect(
      library.getByText("Master services agreement", { exact: true }),
    ).toHaveCount(1);
    const showHistory = page.getByRole("checkbox", {
      name: "Show archived and legacy",
    });
    await showHistory.check();
    await expect(library.getByRole("listitem")).toHaveCount(3);
    await library
      .getByRole("listitem")
      .filter({ hasText: "Master services agreement (legacy)" })
      .click();
    await expect(
      page.getByText("Existing agreement template", { exact: true }),
    ).toBeVisible();
    await showHistory.uncheck();
    await expect(library.getByRole("listitem")).toHaveCount(2);
    await expect(
      page.getByText("Existing agreement template", { exact: true }),
    ).toHaveCount(0);
    const retained = (await (await api.get("/api/agreement-templates")).json())
      .templates;
    expect(
      retained.find(
        (template: { sourceType: string }) =>
          template.sourceType === "legacy_premium_msa",
      ).status,
    ).toBe("published");
    const available = await (
      await api.get(`/api/paperwork?quoteId=${quote.id}`)
    ).json();
    const configured = available.templates.find(
      (t: { id: string }) => t.id === ids[0],
    );
    expect(configured.defaultValues.msa_exclusions).toBe(
      customTerms.exclusions,
    );
    expect(configured.defaultValues.msa_payment_schedule).toContain("30%");
    await page.goto(`/?view=Quotes&project=${quote.id}&tab=paperwork`);
    const paperwork = page.getByRole("region", { name: "Quote paperwork" });
    await expect(
      paperwork.getByRole("heading", {
        name: "Master services agreement",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      paperwork.getByRole("heading", { name: "Quote acceptance", exact: true }),
    ).toBeVisible();
    await expect(
      paperwork.getByRole("button", { name: "Sign in person", exact: true }),
    ).toHaveCount(2);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const contrast = await paperwork
        .locator(".paperwork-status")
        .first()
        .evaluate((badge) => {
          const style = getComputedStyle(badge);
          const luminance = (color: string) => {
            const channels = (color.match(/[\d.]+/g) || [])
              .slice(0, 3)
              .map((value) => {
                const channel = Number(value) / 255;
                return channel <= 0.04045
                  ? channel / 12.92
                  : ((channel + 0.055) / 1.055) ** 2.4;
              });
            return (
              channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
            );
          };
          const foreground = luminance(style.color);
          const background = luminance(style.backgroundColor);
          return (
            (Math.max(foreground, background) + 0.05) /
            (Math.min(foreground, background) + 0.05)
          );
        });
      expect(
        contrast,
        `${theme} paperwork status contrast`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    await expect(
      paperwork.getByText("No paperwork attached", { exact: true }),
    ).toHaveCount(0);
    expect(
      (await (await api.get(`/api/paperwork?quoteId=${quote.id}`)).json())
        .documents,
    ).toHaveLength(0);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expect(
      paperwork.getByRole("button", { name: /Prepare/ }),
    ).toHaveCount(0);
    await expect(
      paperwork.locator(".paperwork-row > details > summary"),
    ).toHaveText(["Details & history", "Details & history"]);
    const defaultQuoteRow = paperwork.getByRole("article").filter({
      has: page.getByRole("heading", {
        name: "Quote acceptance",
        exact: true,
      }),
    });
    await defaultQuoteRow.locator("details > summary").click();
    await expect(defaultQuoteRow.locator("details")).toContainText(
      "Customer paperwork · Signatures required",
    );
    await expect(
      defaultQuoteRow.getByText("Unsent", { exact: true }),
    ).toBeVisible();
    await expect(defaultQuoteRow.locator("details")).not.toContainText(
      "Not sent.",
    );
    const quoteSigners = defaultQuoteRow.getByRole("region", {
      name: "Signers",
      exact: true,
    });
    await expect(quoteSigners.locator("dt")).toHaveText(["Customer"]);
    await expect(quoteSigners.locator("dd")).toContainText(["Taylor Customer"]);
    await expect(quoteSigners.locator("dd")).toContainText([
      "taylor@example.com",
    ]);
    await expect(
      defaultQuoteRow.getByRole("button", { name: "Void paperwork" }),
    ).toHaveCount(0);
    await defaultQuoteRow.locator("details > summary").click();
    const msaRow = paperwork.getByRole("article").filter({
      has: page.getByRole("heading", {
        name: "Master services agreement",
        exact: true,
      }),
    });
    await msaRow.locator("details > summary").click();
    const msaSigners = msaRow.getByRole("region", {
      name: "Signers",
      exact: true,
    });
    await expect(msaSigners.locator("dt")).toHaveText([
      "Premium Remodel representative",
      "Customer",
    ]);
    await expect(msaSigners.locator("dd").last()).toContainText(
      "Taylor Customer",
    );
    await expect(msaSigners.locator("dd").last()).toContainText(
      "taylor@example.com",
    );
    const defaultRepresentative = await msaSigners
      .locator("dd")
      .first()
      .locator("span")
      .allTextContents();
    expect(defaultRepresentative[0]).not.toBe("Premium Remodel representative");
    await msaRow.locator("details > summary").click();
    await expect(
      msaRow.locator(".paperwork-actions > :is(button, a)"),
    ).toHaveText([
      "Edit details",
      "Preview",
      "Sign in person",
      "Send to portal",
    ]);
    await msaRow
      .getByRole("button", { name: "Edit details", exact: true })
      .click();
    const initialDetails = page.getByRole("dialog", {
      name: "Add paperwork",
      exact: true,
    });
    await expect(
      initialDetails
        .getByRole("combobox", { name: "Permit responsibility", exact: true })
        .locator("option"),
    ).toHaveText(["Owner pays", "Premium Remodel pays", "No permits"]);
    await initialDetails
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await msaRow.getByRole("button", { name: "Preview", exact: true }).click();
    const previewDialog = page.getByRole("dialog", {
      name: "Master services agreement",
      exact: true,
    });
    await expect(previewDialog.locator("iframe")).toBeVisible();
    await expect(
      previewDialog.locator("header [data-paperwork-action]"),
    ).toHaveText(["Download PDF", "Close"]);
    await expect(
      page.getByRole("dialog", { name: "Add paperwork" }),
    ).toHaveCount(0);
    await previewDialog
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(
      msaRow.locator(".paperwork-actions > :is(button, a)"),
    ).toHaveText([
      "Edit details",
      "Preview",
      "Sign in person",
      "Send to portal",
    ]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(
      paperwork.locator(".paperwork-row > details > summary"),
    ).toHaveText(["Details & history", "Details & history"]);
    await msaRow.locator("details > summary").click();
    await expect(msaRow.getByText("Unsent", { exact: true })).toBeVisible();
    await expect(msaRow.locator("details")).not.toContainText("Not sent.");
    await expect(msaSigners.locator("dt")).toHaveText([
      "Premium Remodel representative",
      "Customer",
    ]);
    await expect(msaSigners.locator("dd").first().locator("span")).toHaveText(
      defaultRepresentative,
    );
    await expect(msaSigners.locator("dd").last()).toContainText(
      "Taylor Customer",
    );
    await expect(
      msaRow.getByRole("button", { name: "Void paperwork" }),
    ).toBeVisible();
    await msaRow.locator("details > summary").click();
    const ready = await api.post("/api/paperwork/ready", {
      headers,
      data: { templateId: ids[0], quoteId: quote.id },
    });
    expect(ready.status()).toBe(200);
    const msaDocument = await ready.json();
    const msaId = msaDocument.id;
    for (const schedule of ["30% Deposit\n60% Final", "50% -\n50% Final"]) {
      const invalidSchedule = await api.put(`/api/paperwork/${msaId}`, {
        headers,
        data: {
          revision: msaDocument.revision,
          values: { ...msaDocument.values, msa_payment_schedule: schedule },
          recipients: msaDocument.recipients,
        },
      });
      expect(invalidSchedule.status()).toBe(400);
    }
    // An existing customer portal must pick up tablet completions without
    // publishing the document, emailing anyone, or accepting the draft quote.
    const linkId = randomUUID();
    const linked = await company.admin.from("remodel_client_links").insert({
      id: linkId,
      organization_id: company.organizationId,
      project_id: quote.id,
      kind: "quote",
      quote_snapshot: { quote: { ...quote, status: "Sent" }, items: [item] },
    });
    expect(linked.error).toBeNull();
    const priorPortalSecret = process.env.CLIENT_PORTAL_SECRET;
    let tabletToken: string;
    try {
      process.env.CLIENT_PORTAL_SECRET =
        "playwright-only-client-portal-secret-change-before-production";
      tabletToken = createClientEmailToken(linkId, "taylor@example.com");
    } finally {
      if (priorPortalSecret === undefined)
        delete process.env.CLIENT_PORTAL_SECRET;
      else process.env.CLIENT_PORTAL_SECRET = priorPortalSecret;
    }
    const tabletPortal = `/client/${tabletToken}/quote?view=paperwork`;
    expect((await api.get(tabletPortal)).status()).toBe(404);
    customTerms.siteAccess = "Owner will provide access after 8 AM.";
    customTerms.exclusions =
      "Review exclusions with the owner: Roof work is excluded.";
    customTerms.allowances =
      "Review the allowance amounts with the owner: No material allowances are included.";
    expect(
      (
        await api.put(`/api/paperwork/${msaId}`, {
          headers,
          data: {
            revision: msaDocument.revision,
            values: {
              ...msaDocument.values,
              msa_siteaccess: customTerms.siteAccess,
              msa_exclusions: customTerms.exclusions,
              msa_allowances: customTerms.allowances,
              msa_payment_schedule:
                "30% Deposit before work begins\n70% After final walkthrough",
            },
            recipients: msaDocument.recipients,
          },
        })
      ).status(),
    ).toBe(200);
    // Optional edits stay intact when current quote fields are refreshed.
    expect(
      (
        await api.post("/api/paperwork/ready", {
          headers,
          data: { templateId: ids[0], quoteId: quote.id },
        })
      ).status(),
    ).toBe(200);
    await expect(msaRow).toHaveCount(1);
    await expect(msaRow.getByText("Unsent", { exact: true })).toBeVisible();
    const stored = await company.admin
      .from("remodel_agreement_packets")
      .select("data_snapshot,revision")
      .eq("organization_id", company.organizationId)
      .eq("id", msaId)
      .single();
    expect(
      stored.data?.data_snapshot.builtinDocument.agreement.generalTerms,
    ).toEqual(generalTerms.blocks);
    expect(
      stored.data?.data_snapshot.builtinDocument.agreement.paymentSchedule[0]
        .percent,
    ).toBe(30);
    expect(stored.data?.data_snapshot.builtinDocument.agreement.terms).toEqual(
      customTerms,
    );
    const preview = await api.get(`/api/paperwork/${msaId}/document`);
    expect(preview.status()).toBe(200);
    const unsigned = await pdfText(await preview.body());
    expect(unsigned).not.toContain("Document details");
    expect(
      unsigned.match(/Owner will provide access after 8 AM\./g),
    ).toHaveLength(1);
    expect(unsigned).toContain("GENERAL TERMS AND CONDITIONS");
    expect(unsigned).toContain("EXHIBIT G");
    expect(unsigned).toContain("Roof work is excluded.");
    expect(unsigned).not.toContain("Internal scheduling instruction");
    expect(unsigned).toContain(
      "Contractor signature: Pending electronic signature",
    );
    // The API edits above changed the document revision; load it before editing in the UI.
    await page.reload();
    for (const [label, value] of [
      ["Owner pays", "Owner obtains and pays"],
      ["Premium Remodel pays", "Premium Remodel obtains and pays"],
      ["No permits", "No permit required"],
    ]) {
      await msaRow
        .getByRole("button", { name: "Edit details", exact: true })
        .click();
      const details = page.getByRole("dialog", {
        name: "Edit paperwork draft",
        exact: true,
      });
      const permits = details.getByRole("combobox", {
        name: "Permit responsibility",
        exact: true,
      });
      await expect(permits.locator("option")).toHaveText([
        "Owner pays",
        "Premium Remodel pays",
        "No permits",
      ]);
      await permits.selectOption({ label });
      await details
        .getByRole("button", { name: "Save draft", exact: true })
        .click();
      await expect(details).toHaveCount(0);
      const savedPermit = (
        await (await api.get(`/api/paperwork?quoteId=${quote.id}`)).json()
      ).documents.find((document: { id: string }) => document.id === msaId);
      expect(savedPermit.values.msa_permits).toBe(value);
      const permitPdf = await pdfText(
        await (await api.get(`/api/paperwork/${msaId}/document`)).body(),
      );
      expect(permitPdf).toContain(`Permits: ${value}`);
    }
    await msaRow
      .getByRole("button", { name: "Sign in person", exact: true })
      .click();
    await page.waitForURL("**/agreement/**");
    await expect(
      page.getByRole("heading", { name: "Agreement details", exact: true }),
    ).toHaveCount(0);
    const staffUrl = page.url();
    const staffMonitor = await page.context().newPage();
    const staffPaperworkPath = `/?view=Quotes&project=${quote.id}&tab=paperwork`;
    const statusBadge = (title: string) =>
      staffMonitor
        .getByRole("article")
        .filter({
          has: staffMonitor.getByRole("heading", { name: title, exact: true }),
        })
        .filter({ visible: true })
        .locator(".paperwork-status");
    await staffMonitor.goto(staffPaperworkPath);
    await expect(statusBadge("Master services agreement")).toHaveText(
      "Awaiting company signature",
    );
    // Simulate a customer link activated long ago while waiting for the company.
    expect(
      (
        await company.admin
          .from("remodel_agreement_signers")
          .update({
            access_token_hash: "a".repeat(64),
            access_token_expires_at: "2000-01-01T00:00:00Z",
          })
          .eq("organization_id", company.organizationId)
          .eq("packet_id", msaId)
          .eq("party_type", "customer")
      ).error,
    ).toBeNull();
    const [staff, parallelStaff] = await Promise.all(
      [0, 1].map(() =>
        api.post(staffUrl.replace("/agreement/", "/api/agreement-sign/"), {
          headers,
          data: {
            signedName: "Workspace   Admin",
            signatureMethod: "typed",
            signatureStrokes: strokes,
            accepted: true,
            values: {},
          },
        }),
      ),
    );
    expect(staff.status()).toBe(200);
    expect(parallelStaff.status()).toBe(200);
    await expect(statusBadge("Master services agreement")).toHaveText(
      "Awaiting customer signature",
    );
    expect((await api.get(tabletPortal)).status()).toBe(404);
    const next = (await staff.json()).nextSigningUrl;
    expect(next).toContain("/agreement/");
    expect(
      (
        await api.get(next.replace("/agreement/", "/api/agreement-sign/"))
      ).status(),
    ).toBe(200);
    // A retry after a lost response must recover the customer handoff, not say the packet is complete.
    const staffRetry = await api.post(
      staffUrl.replace("/agreement/", "/api/agreement-sign/"),
      {
        headers,
        data: {
          signedName: "Workspace Admin",
          signatureMethod: "typed",
          signatureStrokes: strokes,
          accepted: true,
          values: {},
        },
      },
    );
    expect(staffRetry.status()).toBe(200);
    const retriedHandoff = await staffRetry.json();
    expect(retriedHandoff.completed).toBe(false);
    expect(retriedHandoff.alreadySigned).toBe(true);
    expect(retriedHandoff.nextSigningUrl).toBe(next);
    expect(
      (
        await api.post(next.replace("/agreement/", "/api/agreement-sign/"), {
          headers,
          data: {
            signedName: "Different Customer",
            signatureMethod: "typed",
            signatureStrokes: strokes,
            accepted: true,
            values: {},
          },
        })
      ).status(),
    ).toBe(400);
    const customer = await api.post(
      next.replace("/agreement/", "/api/agreement-sign/"),
      {
        headers,
        data: {
          signedName: "Taylor Customer",
          signatureMethod: "typed",
          signatureStrokes: strokes,
          accepted: true,
          values: {},
        },
      },
    );
    expect(customer.status()).toBe(200);
    await expect(statusBadge("Master services agreement")).toHaveText(
      "Completed",
    );
    const completedRetry = await api.post(
      staffUrl.replace("/agreement/", "/api/agreement-sign/"),
      {
        headers,
        data: {
          signedName: "Workspace Admin",
          signatureMethod: "typed",
          signatureStrokes: strokes,
          accepted: true,
          values: {},
        },
      },
    );
    expect(completedRetry.status()).toBe(200);
    expect((await completedRetry.json()).completed).toBe(true);
    expect(
      (
        await company.admin
          .from("remodel_agreement_packets")
          .select("status")
          .eq("organization_id", company.organizationId)
          .eq("id", msaId)
          .single()
      ).data?.status,
    ).toBe("completed");
    const evidence = await company.admin
      .from("remodel_agreement_signers")
      .select("signature_evidence")
      .eq("organization_id", company.organizationId)
      .eq("packet_id", msaId)
      .eq("party_type", "customer")
      .single();
    expect(evidence.data?.signature_evidence.transactionDate).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    expect(evidence.data?.signature_evidence.cancellationDeadline).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    const completed = await pdfText(
      await (await api.get(`/api/paperwork/${msaId}/document`)).body(),
    );
    expect(completed).toContain("Workspace Admin");
    expect(completed).toContain("Taylor Customer");
    expect(completed).not.toContain("Document details");
    expect(completed).not.toContain(
      "Contractor signature: Pending electronic signature",
    );
    await page.goto(tabletPortal);
    await expect(
      page.getByRole("heading", { name: "Completed Paperwork", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Preview", exact: true }).click();
    await expect(
      page.locator('iframe[title="Master services agreement"]'),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Signature saved" }),
    ).toBeVisible();
    const tabletPacket = await company.admin
      .from("remodel_agreement_packets")
      .select("template_snapshot")
      .eq("organization_id", company.organizationId)
      .eq("id", msaId)
      .single();
    const tabletSnapshot = tabletPacket.data!.template_snapshot;
    expect(tabletSnapshot.portalPublished).toBe(false);
    // Neither staff-only, portal-disabled nor differently addressed copies can
    // unlock the portal, even when they were completed in person.
    for (const patch of [
      { paperwork: { ...tabletSnapshot.paperwork, audience: "staff" } },
      { paperwork: { ...tabletSnapshot.paperwork, portal: false } },
    ]) {
      expect(
        (
          await company.admin
            .from("remodel_agreement_packets")
            .update({ template_snapshot: { ...tabletSnapshot, ...patch } })
            .eq("organization_id", company.organizationId)
            .eq("id", msaId)
        ).error,
      ).toBeNull();
      expect((await api.get(tabletPortal)).status()).toBe(404);
    }
    expect(
      (
        await company.admin
          .from("remodel_agreement_packets")
          .update({ template_snapshot: tabletSnapshot })
          .eq("organization_id", company.organizationId)
          .eq("id", msaId)
      ).error,
    ).toBeNull();
    expect(
      (
        await company.admin
          .from("remodel_agreement_signers")
          .update({ email: "other@example.com" })
          .eq("organization_id", company.organizationId)
          .eq("packet_id", msaId)
          .eq("party_type", "customer")
      ).error,
    ).toBeNull();
    expect((await api.get(tabletPortal)).status()).toBe(404);
    expect(
      (
        await company.admin
          .from("remodel_agreement_signers")
          .update({ email: "taylor@example.com" })
          .eq("organization_id", company.organizationId)
          .eq("packet_id", msaId)
          .eq("party_type", "customer")
      ).error,
    ).toBeNull();
    const accepted = await Promise.all(
      [0, 1].map(() =>
        api.post("/api/paperwork/ready", {
          headers,
          data: { templateId: ids[1], quoteId: quote.id },
        }),
      ),
    );
    for (const response of accepted) expect(response.status()).toBe(200);
    const quoteId = (await accepted[0].json()).id;
    expect((await accepted[1].json()).id).toBe(quoteId);
    const packets = (
      await (await api.get(`/api/paperwork?quoteId=${quote.id}`)).json()
    ).documents;
    expect(packets).toHaveLength(2);
    const quotePdf = await api.get(`/api/paperwork/${quoteId}/document`);
    const before = await pdfText(await quotePdf.body());
    expect(before).not.toContain("Document details");
    expect(before).toContain("Cabinet installation");
    expect(before).toContain("10,000.00");
    expect(before).not.toContain("765,432");
    expect(before).not.toContain("654,321");
    expect(
      (
        await api.patch("/api/workspace", {
          headers,
          data: {
            kind: "scope",
            id: item.id,
            updatedAt: item.updatedAt,
            data: { ...item, estimate: 12000 },
          },
        })
      ).status(),
    ).toBe(200);
    const refreshed = await api.post("/api/paperwork/ready", {
      headers,
      data: { templateId: ids[1], quoteId: quote.id },
    });
    expect(refreshed.status()).toBe(200);
    expect((await refreshed.json()).id).toBe(quoteId);
    const current = await pdfText(
      await (await api.get(`/api/paperwork/${quoteId}/document`)).body(),
    );
    expect(current).toContain("12,000.00");
    expect(current).not.toContain("10,000.00");
    // Already-signed MSA stays frozen while the unsigned quote follows current pricing.
    const signedMsa = await api.post("/api/paperwork/ready", {
      headers,
      data: { templateId: ids[0], quoteId: quote.id },
    });
    expect(signedMsa.status()).toBe(200);
    expect(
      await pdfText(
        await (await api.get(`/api/paperwork/${msaId}/document`)).body(),
      ),
    ).toContain("10,000.00");
    const share = await api.post(`/api/paperwork/${quoteId}`, {
      headers,
      data: { action: "portal", notify: false },
    });
    expect(share.status()).toBe(200);
    const latestItem = (
      await (await api.get("/api/workspace")).json()
    ).scope.find((row: { id: string }) => row.id === item.id);
    const changedAgain = await api.patch("/api/workspace", {
      headers,
      data: {
        kind: "scope",
        id: item.id,
        updatedAt: latestItem.updatedAt,
        data: { ...latestItem, estimate: 14000 },
      },
    });
    expect(changedAgain.status()).toBe(200);
    expect(
      (
        await api.post("/api/paperwork/ready", {
          headers,
          data: { templateId: ids[1], quoteId: quote.id },
        })
      ).status(),
    ).toBe(200);
    const frozen = await pdfText(
      await (await api.get(`/api/paperwork/${quoteId}/document`)).body(),
    );
    expect(frozen).toContain("12,000.00");
    expect(frozen).not.toContain("14,000.00");
    const portalUrl = (await share.json()).portalUrl;
    await staffMonitor.goto(staffPaperworkPath);
    await expect(statusBadge("Quote acceptance")).toHaveText(
      "Awaiting customer signature",
    );
    await page.goto(portalUrl);
    const pendingQuoteRow = page.getByRole("article").filter({
      has: page.getByRole("heading", {
        name: "Quote acceptance",
        exact: true,
      }),
    });
    await expect(pendingQuoteRow.locator("[data-paperwork-action]")).toHaveText(
      ["Preview", "Sign document"],
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(pendingQuoteRow.locator("[data-paperwork-action]")).toHaveText(
      ["Preview", "Sign document"],
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    for (const button of await pendingQuoteRow
      .locator("[data-paperwork-action]")
      .all()) {
      const bounds = await button.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page
      .getByRole("link", { name: "Sign document", exact: true })
      .click();
    await expect(
      page.locator('iframe[title="Quote acceptance"]'),
    ).toBeVisible();
    await expect(page.getByRole("list", { name: "Signing order" })).toHaveCount(
      0,
    );
    expect(new URL(page.url()).pathname).toContain("/client/");
    expect(new URL(page.url()).searchParams.get("document")).toBe(quoteId);
    await expect(
      page.getByRole("link", { name: "Back to your paperwork" }),
    ).toBeVisible();
    // Legacy portal signing URLs must keep the same customer portal, too.
    const documentSrc = await page
      .locator('iframe[title="Quote acceptance"]')
      .getAttribute("src");
    const legacyPath = documentSrc!
      .replace("/api/agreement-sign/", "/agreement/")
      .replace(/\/document$/, "");
    await page.goto(
      `${legacyPath}?returnTo=${encodeURIComponent(new URL(portalUrl).pathname + "?view=paperwork")}`,
    );
    await expect(page).toHaveURL(new RegExp(`document=${quoteId}`));
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const navigation = page.getByRole("navigation", {
        name: "Client navigation",
      });
      if (width === 390) await page.getByText("Menu", { exact: true }).click();
      await expect(
        navigation
          .filter({ visible: true })
          .getByRole("link", { name: "Paperwork", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (width === 390) await page.getByText("Menu", { exact: true }).click();
      await page.screenshot({
        path: test.info().outputPath(`portal-paperwork-${width}.png`),
        fullPage: true,
      });
    }
    await page.getByRole("button", { name: "Type name", exact: true }).click();
    await page
      .getByRole("checkbox", { name: /I have reviewed this document/ })
      .check();
    await page
      .getByRole("button", { name: "Sign document", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Signature saved" }),
    ).toBeVisible();
    await staffMonitor.bringToFront();
    await expect(statusBadge("Quote acceptance")).toHaveText("Completed");
    const acceptedPdf = await pdfText(
      await (await api.get(`/api/paperwork/${quoteId}/document`)).body(),
    );
    await expect(
      page.locator('iframe[title="Quote acceptance"]'),
    ).toHaveAttribute("src", /completion=completed/);
    expect(acceptedPdf).not.toContain("Document details");
    expect(acceptedPdf).toContain("Electronic signature audit");
    expect(
      acceptedPdf.match(/Taylor Customer/g)!.length,
    ).toBeGreaterThanOrEqual(3);
    expect(new URL(page.url()).pathname).toContain("/client/");
    await page.getByRole("link", { name: "Back to your paperwork" }).click();
    await expect(
      page.getByRole("heading", { name: "Completed Paperwork" }),
    ).toBeVisible();
    const workspace = await (await api.get("/api/workspace")).json();
    expect(
      workspace.quotes.find((q: { id: string }) => q.id === quote.id).status,
    ).toBe("Draft");
    expect(workspace.projects).toHaveLength(0);

    // Sending a fresh MSA requires the authenticated company sender's signature first.
    await page.setViewportSize({ width: 1280, height: 844 });
    const pendingPrevious = await api.post("/api/paperwork", {
      headers,
      data: { templateId: ids[0], quoteId: quote.id },
    });
    expect(pendingPrevious.status()).toBe(201);
    const previousId = (await pendingPrevious.json()).id;
    expect(
      (
        await api.post(`/api/paperwork/${previousId}`, {
          headers,
          data: { action: "onsite", notify: false },
        })
      ).status(),
    ).toBe(200);
    const senderDraft = await api.post("/api/paperwork", {
      headers,
      data: {
        templateId: ids[0],
        quoteId: quote.id,
        supersedesId: previousId,
        recipients: [
          { roleId: "staff", name: "Workspace Owner", email: company.email },
          {
            roleId: "customer",
            name: "Taylor Customer",
            email: "taylor@example.com",
          },
        ],
      },
    });
    expect(senderDraft.status()).toBe(201);
    const senderPacketId = (await senderDraft.json()).id;
    await page.goto(`/?view=Quotes&project=${quote.id}&tab=paperwork`);
    await expect(
      page.getByRole("heading", {
        name: "Master services agreement",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(page.locator(".paperwork-history > summary")).toBeVisible();
    await page.locator(".paperwork-history > summary").click();
    await expect(
      page.locator(".paperwork-history").getByRole("button", {
        name: "Preview",
        exact: true,
      }),
    ).toHaveCount(2);
    await page.locator(".paperwork-history > summary").click();
    const senderRow = page
      .getByRole("article")
      .filter({
        has: page.getByRole("heading", {
          name: "Master services agreement",
          exact: true,
        }),
      })
      .filter({
        has: page.getByRole("button", { name: "Edit details", exact: true }),
      });
    await senderRow
      .getByRole("button", { name: "Send to portal", exact: true })
      .click();
    const sendDialog = page.getByRole("dialog", {
      name: "Send paperwork to portal",
    });
    await expect(
      sendDialog.getByText(/Sign as the company representative first/),
    ).toBeVisible();
    await sendDialog
      .getByRole("checkbox", { name: "Notify by email", exact: true })
      .check();
    await sendDialog
      .getByRole("button", { name: "Sign & send to customer", exact: true })
      .click();
    await page.waitForURL("**/agreement/**sender=1**");
    const senderUrl = page.url();
    await staffMonitor.goto(staffPaperworkPath);
    await expect(statusBadge("Master services agreement")).toHaveText(
      "Awaiting company signature",
    );
    const senderSigningApi = new URL(senderUrl).pathname.replace(
      "/agreement/",
      "/api/agreement-sign/",
    );
    await expect(
      page.getByText("Sign before sending", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Print name", exact: true }),
    ).toHaveValue("Workspace Admin");
    expect(
      (
        await request.post(senderSigningApi, {
          headers,
          data: { sendToPortal: { notify: true } },
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await request.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.post(senderSigningApi, {
          headers,
          data: { sendToPortal: { notify: true } },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await api.post(senderSigningApi, {
          headers: { Origin: "https://untrusted.example" },
          data: { sendToPortal: { notify: true } },
        })
      ).status(),
    ).toBe(403);
    const internal = await company.admin
      .from("remodel_agreement_packets")
      .select("template_snapshot")
      .eq("organization_id", company.organizationId)
      .eq("id", senderPacketId)
      .single();
    expect(internal.error).toBeNull();
    expect(internal.data?.template_snapshot.portalPublished).toBe(false);
    expect(internal.data?.template_snapshot.notifyEmail).toBe(false);
    expect(
      (
        await company.admin
          .from("remodel_agreement_packets")
          .select("status")
          .eq("organization_id", company.organizationId)
          .eq("id", previousId)
          .single()
      ).data?.status,
    ).toBe("sent");
    await page.screenshot({
      path: test.info().outputPath("sender-sign-before-send.png"),
      fullPage: true,
    });
    expect(await (await api.get(portalUrl)).text()).not.toContain(
      `document=${senderPacketId}`,
    );
    await page.getByRole("button", { name: "Type name", exact: true }).click();
    await page
      .getByRole("checkbox", { name: /I have reviewed this document/ })
      .check();
    await page
      .getByRole("button", { name: "Sign & send to customer", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Signature saved", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "This agreement is available to the customer in their portal.",
      ),
    ).toBeVisible();
    await staffMonitor.bringToFront();
    await expect(statusBadge("Master services agreement")).toHaveText(
      "Awaiting customer signature",
    );
    // Missing test mailbox credentials must not erase a signature or force a re-sign.
    await expect(
      page.getByRole("button", { name: "Retry customer email", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Retry customer email", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Retry customer email", exact: true }),
    ).toBeEnabled();
    const companySignature = await company.admin
      .from("remodel_agreement_signers")
      .select("id,status,signed_at")
      .eq("organization_id", company.organizationId)
      .eq("packet_id", senderPacketId)
      .eq("party_type", "staff");
    expect(companySignature.error).toBeNull();
    expect(companySignature.data).toHaveLength(1);
    expect(companySignature.data![0].status).toBe("signed");
    expect(companySignature.data![0].signed_at).toBeTruthy();
    expect(
      (
        await company.admin
          .from("remodel_agreement_packets")
          .select("status")
          .eq("organization_id", company.organizationId)
          .eq("id", previousId)
          .single()
      ).data?.status,
    ).toBe("void");
    await page.goto(portalUrl);
    await page
      .getByRole("link", { name: "Sign document", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Master services agreement",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Client navigation" }),
    ).toBeVisible();
    const customerToken = (await page
      .locator('iframe[title="Master services agreement"]')
      .getAttribute("src"))!
      .replace("/api/agreement-sign/", "")
      .replace("/document", "");
    expect(
      (
        await api.post(`/api/agreement-sign/${customerToken}`, {
          headers,
          data: { sendToPortal: { notify: true } },
        })
      ).status(),
    ).toBe(403);
    await page.getByRole("button", { name: "Type name", exact: true }).click();
    await page
      .getByRole("checkbox", { name: /I have reviewed this document/ })
      .check();
    await page
      .getByRole("button", { name: "Sign document", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Signature saved", exact: true }),
    ).toBeVisible();
    // The current-quote document follows the same tablet-to-portal path as the MSA.
    await staffMonitor.bringToFront();
    await expect(statusBadge("Master services agreement")).toHaveText(
      "Completed",
    );
    const tabletQuote = await api.post("/api/paperwork", {
      headers,
      data: { templateId: ids[1], quoteId: quote.id, supersedesId: quoteId },
    });
    expect(tabletQuote.status()).toBe(201);
    const tabletQuoteId = (await tabletQuote.json()).id;
    const tabletQuoteStart = await api.post(`/api/paperwork/${tabletQuoteId}`, {
      headers,
      data: { action: "onsite", notify: false },
    });
    expect(tabletQuoteStart.status()).toBe(200);
    const tabletQuoteUrl = (await tabletQuoteStart.json()).url;
    await staffMonitor.goto(staffPaperworkPath);
    await expect(statusBadge("Quote acceptance")).toHaveText(
      "Awaiting customer signature",
    );
    const tabletQuotePortal = `${portalUrl}&document=${tabletQuoteId}`;
    expect((await api.get(tabletQuotePortal)).status()).toBe(404);
    expect(
      (
        await api.post(
          tabletQuoteUrl.replace("/agreement/", "/api/agreement-sign/"),
          {
            headers,
            data: {
              signedName: "Taylor Customer",
              signatureMethod: "typed",
              signatureStrokes: strokes,
              accepted: true,
              values: {},
            },
          },
        )
      ).status(),
    ).toBe(200);
    await page.goto(portalUrl);
    const completedQuoteRow = page
      .getByRole("article")
      .filter({
        has: page.getByRole("heading", {
          name: "Quote acceptance",
          exact: true,
        }),
      })
      .filter({ visible: true });
    await expect(completedQuoteRow).toHaveCount(1);
    await expect(
      completedQuoteRow.getByRole("link", {
        name: "Preview",
        exact: true,
      }),
    ).toHaveAttribute("href", new RegExp(`document=${tabletQuoteId}`));
    await completedQuoteRow
      .getByRole("link", { name: "Preview", exact: true })
      .click();
    await expect(
      page.locator('iframe[title="Quote acceptance"]'),
    ).toBeVisible();
    await staffMonitor.bringToFront();
    await expect(statusBadge("Quote acceptance")).toHaveText("Completed");
    await staffMonitor.close();
  },
);
