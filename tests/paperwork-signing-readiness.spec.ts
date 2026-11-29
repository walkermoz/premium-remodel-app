import { test, expect, password } from "./supabase-fixture";
import { premiumPaperworkDefaults } from "@/lib/premium-paperwork-defaults";
const cloud = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
const headers = { Origin: "http://localhost:3100" };

cloud(
  "quote signing accepts a permitted short name and blocks incomplete drawing before submission",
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
    const template = premiumPaperworkDefaults[1];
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
            changeNote: "Signing readiness regression",
          },
        })
      ).status(),
    ).toBe(200);
    const createdQuote = await api.post("/api/workspace", {
      headers,
      data: {
        kind: "quote",
        data: {
          name: "Short-name signing",
          address: "100 Temporary Test Lane",
          client: "A",
          clientEmail: "a@example.com",
          clientPhone: "",
          startDate: "",
          endDate: "",
          status: "Draft",
          description: "Local software verification",
          category: "Kitchen",
          cover: "",
        },
      },
    });
    expect(createdQuote.status()).toBe(201);
    const quote = await createdQuote.json();
    expect(
      (
        await api.post("/api/workspace", {
          headers,
          data: {
            kind: "scope",
            data: {
              projectId: quote.id,
              title: "Planning",
              details: "Local verification",
              quantity: 1,
              unit: "job",
              estimate: 100,
              subCost: 0,
              materialCost: 0,
              contractorId: "",
              status: "To do",
            },
          },
        })
      ).status(),
    ).toBe(201);
    const prepared = await api.post("/api/paperwork/ready", {
      headers,
      data: { templateId: draft.id, quoteId: quote.id },
    });
    expect(prepared.status()).toBe(200);
    const document = await prepared.json();
    const started = await api.post(`/api/paperwork/${document.id}`, {
      headers,
      data: { action: "onsite", notify: false },
    });
    expect(started.status()).toBe(200);
    await page.goto((await started.json()).url);
    const name = page.getByRole("textbox", { name: "Print name", exact: true });
    await expect(name).toHaveValue("A");
    await expect(name).toHaveAttribute("minlength", "1");
    const pad = page.getByRole("img", {
      name: "Draw your signature",
      exact: true,
    });
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width / 2 + 2,
      box.y + box.height / 2 + 2,
    );
    await page.mouse.up();
    await page
      .getByRole("checkbox", { name: /intend my electronic signature/ })
      .check();
    await expect(
      page.getByRole("button", { name: "Sign document", exact: true }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Type name", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Sign document", exact: true }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Sign document", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Signature saved", exact: true }),
    ).toBeVisible();
    const signed = await company.admin
      .from("remodel_agreement_packets")
      .select("status")
      .eq("organization_id", company.organizationId)
      .eq("id", document.id)
      .single();
    expect(signed.data?.status).toBe("completed");
  },
);
