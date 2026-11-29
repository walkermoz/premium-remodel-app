import { test, expect, password } from "./supabase-fixture";
import { premiumPaperworkDefaults } from "@/lib/premium-paperwork-defaults";

const cloud = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
const headers = { Origin: "http://localhost:3100" };

cloud(
  "planning quote MSA previews without overriding real allowance review",
  async ({ company, page }) => {
    const api = page.request;
    expect(
      (
        await api.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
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
    const template = premiumPaperworkDefaults[0];
    const createdTemplate = await api.post("/api/agreement-templates", {
      headers,
      data: {
        name: template.name,
        description: template.description,
        definition: template.definition,
      },
    });
    expect(createdTemplate.status()).toBe(201);
    const draft = await createdTemplate.json();
    expect(
      (
        await api.post(`/api/agreement-templates/${draft.id}/publish`, {
          headers,
          data: {
            revision: draft.revision,
            changeNote: "Allowance regression",
          },
        })
      ).status(),
    ).toBe(200);
    const createdQuote = await api.post("/api/workspace", {
      headers,
      data: {
        kind: "quote",
        data: {
          name: "Kitchen planning",
          address: "100 Temporary Test Lane",
          client: "Taylor Customer",
          clientEmail: "taylor@example.com",
          clientPhone: "",
          startDate: "",
          endDate: "",
          status: "Draft",
          description: "Kitchen remodeling consultation and estimate.",
          quoteNotes:
            "Preliminary quote for review. Final scope and pricing to be confirmed.",
          category: "Kitchen",
          cover: "",
        },
      },
    });
    expect(createdQuote.status()).toBe(201);
    const quote = await createdQuote.json();
    const createdScope = await api.post("/api/workspace", {
      headers,
      data: {
        kind: "scope",
        data: {
          projectId: quote.id,
          title: "Kitchen planning allowance",
          details:
            "Preliminary allowance for kitchen layout and finish planning. Final scope and pricing to be confirmed.",
          quantity: 1,
          unit: "job",
          estimate: 100,
          subCost: 0,
          materialCost: 0,
          contractorId: "",
          status: "To do",
        },
      },
    });
    expect(createdScope.status()).toBe(201);
    const scope = await createdScope.json();
    const blankTerm = await api.post("/api/paperwork", {
      headers,
      data: {
        templateId: draft.id,
        quoteId: quote.id,
        values: { msa_exclusions: "   " },
      },
    });
    expect(blankTerm.status()).toBe(400);
    expect((await blankTerm.json()).error).toContain("Exclusions is required");

    await page.goto(`/?view=Quotes&project=${quote.id}&tab=paperwork`);
    const msa = page.getByRole("article").filter({
      has: page.getByRole("heading", {
        name: "Master services agreement",
        exact: true,
      }),
    });
    await msa.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page.getByRole("dialog", {
      name: "Master services agreement",
      exact: true,
    });
    await expect(preview.locator("iframe")).toBeVisible();
    const records = await (
      await api.get(`/api/paperwork?quoteId=${quote.id}`)
    ).json();
    expect(records.documents).toHaveLength(1);
    const document = records.documents[0];
    expect(document.values.msa_allowances).toBe(
      "No material allowances are included.",
    );
    const stored = await company.admin
      .from("remodel_agreement_packets")
      .select("data_snapshot,status")
      .eq("organization_id", company.organizationId)
      .eq("id", document.id)
      .single();
    expect(stored.error).toBeNull();
    const agreement = stored.data!.data_snapshot.builtinDocument.agreement;
    expect(agreement.scope[0].title).toBe("Kitchen planning allowance");
    expect(agreement.price).toBe(100);
    expect(agreement.terms.allowances).toBe(document.values.msa_allowances);
    expect(stored.data!.status).toBe("draft");
    await preview.getByRole("button", { name: "Close", exact: true }).click();

    // Adding a real selection allowance must still prevent unreviewed preparation.
    expect(
      (
        await api.patch("/api/workspace", {
          headers,
          data: {
            kind: "scope",
            id: scope.id,
            updatedAt: scope.updatedAt,
            data: {
              ...scope,
              title: "Tile allowance",
              details: "$1,200 tile selection allowance",
              estimate: 1200,
            },
          },
        })
      ).status(),
    ).toBe(200);
    const blocked = await api.post("/api/paperwork/ready", {
      headers,
      data: { templateId: draft.id, quoteId: quote.id },
    });
    expect(blocked.status()).toBe(400);
    expect((await blocked.json()).error).toContain("Selections and allowances");
  },
);
