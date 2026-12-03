import { test, expect, password } from "./supabase-fixture";
import { randomUUID } from "node:crypto";
import {
  prepareMsa,
  cancellationDeadline,
  easternDate,
} from "@/lib/msa-contract";
import {
  acceptedScopeSnapshot,
  defaultMsaContractTerms,
} from "@/lib/msa-draft";
import { scopeTotal } from "@/lib/project-finances";
import { createClientEmailToken } from "@/lib/client-portal-token";

test("scope totals round each line to cents and ignore archived prices", () => {
  expect(scopeTotal([{ estimate: 5000.01 }, { estimate: 1000.02 }])).toBe(
    6000.03,
  );
  expect(
    scopeTotal([{ estimate: 5000.01, archived: true }, { estimate: 1000.02 }]),
  ).toBe(1000.02);
  expect(scopeTotal([{ estimate: 0.1 }, { estimate: 0.2 }])).toBe(0.3);
});

const cloudTest = process.env.RUN_SUPABASE_TESTS === "1" ? test : test.skip;
cloudTest(
  "archive and restore match dashboard, existing portal links, invoices, payments, scope lists and PDFs",
  async ({ company, page, browser }) => {
    const api = page.request;
    const headers = { Origin: "http://localhost:3100" };
    expect(
      (
        await api.post("/api/auth", {
          headers,
          data: { action: "login", email: company.email, password },
        })
      ).status(),
    ).toBe(200);
    const create = async (kind: string, data: Record<string, unknown>) => {
      const response = await api.post("/api/workspace", {
        headers,
        data: { kind, data },
      });
      expect(response.status(), await response.text()).toBe(201);
      return response.json();
    };
    const common = {
      client: "Taylor Customer",
      clientEmail: "taylor@example.com",
      clientPhone: "",
      address: "100 Sample Lane",
      description: "Software verification only",
      category: "Kitchen",
      cover: "",
      startDate: "",
      endDate: "",
    };
    const original = await create("quote", {
      ...common,
      name: "Original quote",
      status: "Draft",
    });
    const project = await create("project", {
      ...common,
      name: "Active scope balance verification",
      status: "Planning",
    });
    const values = {
      quantity: 1,
      unit: "job",
      subCost: 0,
      materialCost: 0,
      contractorId: "",
      status: "To do",
    };
    await create("scope", {
      ...values,
      projectId: original.id,
      title: "Original signed scope",
      estimate: 6000.03,
    });
    const first = await create("scope", {
      ...values,
      projectId: project.id,
      title: "Optional cabinetry",
      estimate: 5000.01,
    });
    const second = await create("scope", {
      ...values,
      projectId: project.id,
      title: "Finish carpentry",
      estimate: 1000.02,
    });
    const now = new Date().toISOString();
    const sourceShared = await company.admin
      .from("remodel_records")
      .update({
        data: { ...original, status: "Sent", quoteSentAt: now, updatedAt: now },
        updated_at: now,
      })
      .eq("organization_id", company.organizationId)
      .eq("id", original.id);
    expect(sourceShared.error).toBeNull();
    const originalLink = await api.post("/api/client-links", {
      headers,
      data: { projectId: original.id, kind: "quote" },
    });
    expect(originalLink.status()).toBe(201);

    const acceptedScope = acceptedScopeSnapshot(
      [first, second],
      project.category,
    );
    const projectTerms = {
      ...project,
      updatedAt: now,
      sourceQuoteId: original.id,
      quoteAcceptedAt: now,
      contractPrice: 6000.03,
      acceptedQuoteScope: acceptedScope,
      msaPaymentSchedule: [
        { id: "deposit", milestone: "Deposit", percent: 50 },
        { id: "finish", milestone: "Completion", percent: 50 },
      ],
      msaContractTerms: defaultMsaContractTerms(project, acceptedScope),
      msaPermitResponsibility: "Owner obtains and pays",
    };
    const signer = await company.admin
      .from("profiles")
      .select("id,full_name")
      .eq("organization_id", company.organizationId)
      .single();
    expect(signer.error).toBeNull();
    const strokes = [
      [
        [0.1, 0.1],
        [0.3, 0.3],
      ],
    ] as Array<Array<[number, number]>>;
    const prepared = prepareMsa(
      projectTerms,
      [first, second],
      {
        owner: project.client,
        ownerEmail: project.clientEmail,
        signerTitle: "Owner",
        signatureStrokes: strokes,
      },
      { id: signer.data!.id, name: signer.data!.full_name },
      now,
    );
    // Synthetic fixture in disposable local Supabase; no signing action or real contract.
    const agreement = {
      ...prepared,
      status: "signed",
      transactionDate: easternDate(now),
      cancellationDeadline: cancellationDeadline(easternDate(now)),
      customerSignature: {
        name: project.client,
        signedAt: now,
        signatureStrokes: strokes,
      },
    };
    const seeded = await company.admin
      .from("remodel_records")
      .update({
        data: { ...projectTerms, msaAgreement: agreement },
        updated_at: now,
      })
      .eq("organization_id", company.organizationId)
      .eq("id", project.id);
    expect(seeded.error).toBeNull();
    for (const [id, amount] of [
      [original.id, 500.01],
      [project.id, 400.02],
    ] as const) {
      const activityId = randomUUID();
      const receipt = await company.admin.from("remodel_records").insert({
        id: activityId,
        organization_id: company.organizationId,
        created_by: signer.data!.id,
        updated_by: signer.data!.id,
        kind: "activity",
        project_id: id,
        updated_at: now,
        data: {
          id: activityId,
          createdAt: now,
          updatedAt: now,
          projectId: id,
          activityType: "Payment received",
          actorId: signer.data!.id,
          actorName: signer.data!.full_name,
          authorId: signer.data!.id,
          authorName: signer.data!.full_name,
          occurredAt: now,
          summary: "Software payment fixture",
          notes: "",
          amount,
          party: project.client,
          paymentMethod: "Check",
          attachmentIds: [],
          contractorId: "",
        },
      });
      expect(receipt.error).toBeNull();
    }
    const linkResponse = await api.post("/api/client-links", {
      headers,
      data: { projectId: project.id, kind: "project" },
    });
    expect(linkResponse.status()).toBe(201);
    const link = await linkResponse.json();
    const token = new URL(link.url).pathname.split("/")[2];
    const portalUrl = `/client/${token}/quote`;
    process.env.CLIENT_PORTAL_SECRET =
      "playwright-only-client-portal-secret-change-before-production";
    const emailToken = createClientEmailToken(
      token.split(".")[0],
      common.clientEmail,
    );
    const emailPortalUrl = `/client/${emailToken}/quote`;
    const customer = await browser.newContext();
    const portal = await customer.newPage();
    const verify = async (
      total: string,
      balance: string,
      deposit: string,
      firstVisible: boolean,
      secondVisible: boolean,
    ) => {
      await page.goto(`/?view=Projects&project=${project.id}`);
      await expect(
        page.locator(".scope-metrics > div").first().locator("strong"),
      ).toHaveText(total);
      await expect(
        page.getByRole("region", { name: "Checks & payments" }),
      ).toContainText(balance);
      await portal.goto(`${portalUrl}?view=invoices`);
      const invoice = portal.getByRole("region", { name: /^Invoice INV-/ });
      await expect(
        invoice
          .getByText("Project total", { exact: true })
          .locator("..")
          .locator("dd"),
      ).toHaveText(total);
      await expect(
        invoice
          .getByText("Payments received", { exact: true })
          .locator("..")
          .locator("dd"),
      ).toHaveText("$900.03");
      await expect(
        invoice
          .getByText("Remaining balance", { exact: true })
          .locator("..")
          .locator("dd"),
      ).toHaveText(balance);
      await expect(
        invoice
          .getByText("Deposit currently due", { exact: true })
          .locator("..")
          .locator("strong"),
      ).toHaveText(deposit);
      await portal.goto(`${portalUrl}?view=quotes`);
      const current = portal
        .getByRole("link")
        .filter({ hasText: "Active project" });
      await expect(current).toContainText(total);
      await portal.goto(`${emailPortalUrl}?view=quotes`);
      await expect(
        portal.getByRole("link").filter({ hasText: "Active project" }),
      ).toContainText(total);
      const historical = portal.getByRole("link").filter({ hasText: "Sent" });
      await expect(historical).toContainText("$6,000.03");
      await portal.goto(portalUrl + "?view=detail");
      const pdf = await portal.request.get(`/api/client-quote/${token}/pdf`);
      expect(pdf.status()).toBe(200);
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const task = getDocument({ data: new Uint8Array(await pdf.body()) });
      const parsed = await task.promise;
      const lines: string[] = [];
      for (let number = 1; number <= parsed.numPages; number++) {
        const page = await parsed.getPage(number);
        const content = await page.getTextContent();
        lines.push(
          ...content.items.flatMap((item) => ("str" in item ? [item.str] : [])),
        );
      }
      const text = lines.join(" ");
      expect(text).toContain(total);
      expect(text.includes(first.title)).toBe(firstVisible);
      expect(text.includes(second.title)).toBe(secondVisible);
      await task.destroy();
    };
    const change = async (id: string, archived: boolean) => {
      const workspace = await (await api.get("/api/workspace")).json();
      const item = workspace.scope.find((row: { id: string }) => row.id === id);
      const response = await api.patch("/api/workspace", {
        headers,
        data: {
          kind: "scope",
          id,
          updatedAt: item.updatedAt,
          data: { ...item, archived },
        },
      });
      expect(response.status(), await response.text()).toBe(200);
    };
    await verify("$6,000.03", "$5,100.00", "$2,099.99", true, true);
    await change(first.id, true);
    await verify("$1,000.02", "$99.99", "$0.00", false, true);
    await change(second.id, true);
    await verify("$0.00", "$0.00", "$0.00", false, false);
    await change(first.id, false);
    await verify("$5,000.01", "$4,099.98", "$1,599.98", true, false);
    await change(second.id, false);
    await verify("$6,000.03", "$5,100.00", "$2,099.99", true, true);
    // Same project, same previously issued token, legacy quote-kind link.
    const legacy = await company.admin
      .from("remodel_client_links")
      .update({
        kind: "quote",
        quote_snapshot: {
          quote: { ...projectTerms, status: "Sent" },
          items: [first, second],
        },
      })
      .eq("organization_id", company.organizationId)
      .eq("project_id", project.id);
    expect(legacy.error).toBeNull();
    await change(first.id, true);
    await verify("$1,000.02", "$99.99", "$0.00", false, true);
    await change(first.id, false);
    await verify("$6,000.03", "$5,100.00", "$2,099.99", true, true);
    const saved = await company.admin
      .from("remodel_records")
      .select("data")
      .eq("organization_id", company.organizationId)
      .eq("id", project.id)
      .single();
    expect(saved.data?.data.msaAgreement).toEqual(agreement);
    await customer.close();
  },
);
