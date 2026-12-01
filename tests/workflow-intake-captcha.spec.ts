import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { test, expect } from "@playwright/test";
import {
  intakeCaptchaPolicies,
  stripIntakeCaptchaTokens,
  workflowIntakeCaptchaSchema,
} from "@/lib/workflows/intake-captcha";
import { verifyIntakeCaptchaPolicies } from "@/lib/workflows/intake-captcha-verification";
import { websiteLeadWorkflowSeed } from "@/lib/workflows/seeds";
import { workflowCanPublish } from "@/lib/workflows/validate";
import { workflowConnectionIssues } from "@/lib/workflows/connection-validation";
import { demoConnectionRegistry } from "@/lib/organization-connections.types";

function fixture(hostname: string, action: string, tokenField = "proof") {
  const definition = websiteLeadWorkflowSeed({
    triggerMode: "inbound_webhook",
  });
  const policy = {
    enabled: true,
    secretId: randomUUID(),
    allowedHostnames: [hostname],
    expectedAction: action,
    tokenField,
  };
  definition.graph.nodes[0].config.captcha = policy;
  return {
    organizationId: randomUUID(),
    definition,
    policy,
    policies: intakeCaptchaPolicies(definition, "trigger.inboundWebhook"),
  };
}

test("CAPTCHA publishes as trigger configuration with a same-organization secret requirement", () => {
  const company = fixture("company-a.example", "estimate_request");
  expect(workflowCanPublish(company.definition).valid).toBe(true);
  const registry = demoConnectionRegistry();
  const foreign = workflowConnectionIssues(
    company.definition,
    registry,
    new Set([randomUUID()]),
  );
  expect(
    foreign.some(
      (issue) => issue.nodeId === "website-form" && issue.severity === "error",
    ),
  ).toBe(true);
  expect(
    workflowConnectionIssues(
      company.definition,
      registry,
      new Set([company.policy.secretId]),
    ).some((issue) => issue.nodeId === "website-form"),
  ).toBe(false);
  company.definition.graph.nodes[0].config.captcha = {
    ...company.policy,
    secretId: "",
  };
  expect(workflowCanPublish(company.definition).valid).toBe(false);
  for (const allowedHostnames of [
    [],
    ["https://company-a.example/path"],
    ["*.example"],
    ["company-a.example:443"],
  ])
    expect(
      workflowIntakeCaptchaSchema.safeParse({
        ...company.policy,
        allowedHostnames,
      }).success,
    ).toBe(false);
});

test("CAPTCHA cannot skip its connection requirement and conflicting checks cannot reuse a token field", () => {
  const company = fixture("company.example", "contact");
  Object.assign(company.definition.graph.nodes[0].config, {
    enabled: false,
    connectionFailureBehavior: "skip",
  });
  expect(
    workflowConnectionIssues(
      company.definition,
      demoConnectionRegistry(),
      new Set(),
    ).some(
      (issue) => issue.nodeId === "website-form" && issue.severity === "error",
    ),
  ).toBe(true);
  const second = structuredClone(company.definition.graph.nodes[0]);
  second.id = "second-form";
  second.outgoing = second.outgoing.map((edge) => ({
    ...edge,
    id: `second-${edge.id}`,
  }));
  second.config.captcha = {
    ...company.policy,
    expectedAction: "different_action",
  };
  company.definition.graph.nodes.push(second);
  company.definition.graph.entryNodeIds.push(second.id);
  expect(
    workflowCanPublish(company.definition).issues.some(
      (issue) => issue.code === "captcha_token_conflict",
    ),
  ).toBe(true);
});

test("each business verifies with its own secret, domains, action and token field", async () => {
  const companies = [
    fixture("company-a.example", "estimate_request"),
    fixture("company-b.example", "book_visit", "captcha_answer"),
  ];
  for (const company of companies) {
    let requests = 0;
    const result = await verifyIntakeCaptchaPolicies(
      {
        organizationId: company.organizationId,
        policies: [...company.policies, ...company.policies],
        payload: { [company.policy.tokenField]: "fresh-proof" },
        origin: `https://${company.policy.allowedHostnames[0]}`,
      },
      {
        secretValue: async (org, secret) => {
          expect(org).toBe(company.organizationId);
          expect(secret).toBe(company.policy.secretId);
          return `private-key-for-${org}`;
        },
        request: async (_url, options) => {
          requests++;
          expect(JSON.parse(options?.body as string)).toEqual({
            secret: `private-key-for-${company.organizationId}`,
            response: "fresh-proof",
          });
          return Response.json({
            success: true,
            hostname: company.policy.allowedHostnames[0],
            action: company.policy.expectedAction,
          });
        },
      },
    );
    expect(result).toEqual({ ok: true });
    expect(requests).toBe(1);
  }
});

test("other businesses cannot borrow a connection, proof, or caller-supplied bypass", async () => {
  const company = fixture("company-b.example", "book_visit");
  const input = {
    organizationId: company.organizationId,
    policies: company.policies,
    payload: {
      proof: "company-a-proof",
      captcha_enabled: false,
      organization_id: "company-a",
    },
  };
  const resolve = async (org: string) => {
    expect(org).toBe(company.organizationId);
    return "company-b-secret";
  };
  for (const proof of [
    { success: true, hostname: "company-a.example", action: "book_visit" },
    {
      success: true,
      hostname: "company-b.example",
      action: "estimate_request",
    },
    { success: false },
  ])
    expect(
      await verifyIntakeCaptchaPolicies(input, {
        secretValue: resolve,
        request: async () => Response.json(proof),
      }),
    ).toMatchObject({ ok: false, status: 400 });
  let providerCalled = false;
  expect(
    await verifyIntakeCaptchaPolicies(input, {
      secretValue: async () => {
        throw new Error("Foreign or deleted secret");
      },
      request: async () => {
        providerCalled = true;
        return Response.json({ success: true });
      },
    }),
  ).toMatchObject({ ok: false, status: 503 });
  expect(providerCalled).toBe(false);
});

test("unprotected businesses do not inherit platform CAPTCHA settings", async () => {
  expect(
    workflowIntakeCaptchaSchema.safeParse({
      enabled: false,
      secretId: "",
      allowedHostnames: [],
      tokenField: "",
    }).success,
  ).toBe(true);
  const company = fixture("company-b.example", "book_visit");
  company.definition.graph.nodes[0].config.captcha = { enabled: false };
  const result = await verifyIntakeCaptchaPolicies(
    {
      organizationId: company.organizationId,
      policies: intakeCaptchaPolicies(
        company.definition,
        "trigger.inboundWebhook",
      ),
      payload: {},
    },
    {
      secretValue: async () => {
        throw new Error("Must not load another business's secret");
      },
      request: async () => {
        throw new Error("Must not call provider");
      },
    },
  );
  expect(result).toEqual({ ok: true });
});

test("server-to-server handlers still require a permitted verified hostname; claimed origins cannot bypass it", async () => {
  const company = fixture("company.example", "book_visit");
  const input = {
    organizationId: company.organizationId,
    policies: company.policies,
    payload: { proof: "token" },
  };
  const deps = {
    secretValue: async () => "own-secret",
    request: async () =>
      Response.json({
        success: true,
        hostname: "company.example",
        action: "book_visit",
      }),
  };
  expect(await verifyIntakeCaptchaPolicies(input, deps)).toEqual({ ok: true });
  expect(
    await verifyIntakeCaptchaPolicies(
      { ...input, origin: "https://other.example" },
      deps,
    ),
  ).toMatchObject({ ok: false, status: 400 });
  expect(
    await verifyIntakeCaptchaPolicies(input, {
      ...deps,
      request: async () =>
        Response.json({
          success: true,
          hostname: "other.example",
          action: "book_visit",
        }),
    }),
  ).toMatchObject({ ok: false, status: 400 });
});

test("configured proof fields are never saved or compared as submission identity", () => {
  const company = fixture("company.example", "contact", "proof");
  const clean = { email: "test@example.com", smsAppointmentOptIn: false };
  expect(
    stripIntakeCaptchaTokens(
      {
        ...clean,
        proof: "first",
        turnstile_token: "also-secret",
        "cf-turnstile-response": "another",
      },
      company.policies,
    ),
  ).toEqual(clean);
  expect(
    stripIntakeCaptchaTokens(
      { ...clean, proof: "fresh-retry" },
      company.policies,
    ),
  ).toEqual(clean);
  company.definition.graph.nodes[0].config.captcha = null;
  expect(() =>
    intakeCaptchaPolicies(company.definition, "trigger.inboundWebhook"),
  ).toThrow();
});

test("legacy import is atomic, organization-scoped, repeatable, and preserves draft edits and history", async () => {
  const db = new PGlite();
  const org = randomUUID(),
    otherOrg = randomUUID(),
    workflowId = randomUUID(),
    publishedId = randomUUID(),
    draftId = randomUUID(),
    secretId = randomUUID(),
    foreignSecretId = randomUUID();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create table remodel_organization_secrets(id uuid primary key,organization_id uuid);
      create table remodel_workflows(id uuid primary key,organization_id uuid,published_version_id uuid,current_draft_version_id uuid,draft_revision bigint,updated_at timestamptz);
      create table remodel_workflow_versions(id uuid primary key,organization_id uuid,workflow_id uuid,version_number bigint,state text,graph jsonb,settings jsonb,layout jsonb,metadata jsonb default '{}',change_note text,published_at timestamptz,unique(workflow_id,version_number));
      create table remodel_workflow_trigger_subscriptions(organization_id uuid,workflow_id uuid,version_id uuid,node_id text);`);
    await db.exec(
      await readFile(
        "supabase/migrations/202612010001_workflow_intake_captcha.sql",
        "utf8",
      ),
    );
    await db.exec(
      await readFile(
        "supabase/migrations/202612010001_workflow_intake_captcha.sql",
        "utf8",
      ),
    );
    const published = websiteLeadWorkflowSeed();
    const draft = structuredClone(published);
    draft.graph.nodes[1].name = "An owner's unpublished edit";
    draft.graph.nodes[0].config.captcha = { enabled: false };
    await db.query(
      "insert into remodel_organization_secrets values ($1,$2),($3,$4)",
      [secretId, org, foreignSecretId, otherOrg],
    );
    await db.query(
      "insert into remodel_workflows values ($1,$2,$3,$4,7,now())",
      [workflowId, org, publishedId, draftId],
    );
    for (const [id, number, state, definition] of [
      [publishedId, 1, "published", published],
      [draftId, 2, "draft", draft],
    ] as const)
      await db.query(
        "insert into remodel_workflow_versions(id,organization_id,workflow_id,version_number,state,graph,settings,layout) values($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          id,
          org,
          workflowId,
          number,
          state,
          definition.graph,
          definition.settings,
          definition.layout,
        ],
      );
    await db.query(
      "insert into remodel_workflow_trigger_subscriptions values($1,$2,$3,'website-form')",
      [org, workflowId, publishedId],
    );
    const policy = {
      enabled: true,
      secretId,
      allowedHostnames: ["company.example"],
      expectedAction: "lead_form",
      tokenField: "turnstile_token",
    };
    const sql =
      "select remodel_import_workflow_intake_captcha($1,$2,$3) as result";
    await expect(
      db.query(sql, [
        org,
        workflowId,
        { ...policy, secretId: foreignSecretId },
      ]),
    ).rejects.toThrow(/belong to this organization/);
    await expect(
      db.query(sql, [
        otherOrg,
        workflowId,
        { ...policy, secretId: foreignSecretId },
      ]),
    ).rejects.toThrow(/Workflow not found/);
    expect(
      (
        await db.query<{ result: { result: string } }>(sql, [
          org,
          workflowId,
          policy,
        ])
      ).rows[0].result.result,
    ).toBe("imported");
    const rows = await db.query<{
      id: string;
      state: string;
      graph: typeof published.graph;
    }>(
      "select id,state,graph from remodel_workflow_versions order by version_number",
    );
    expect(rows.rows).toHaveLength(4);
    expect(rows.rows[0].graph).toEqual(published.graph);
    expect(rows.rows[1].graph).toEqual(draft.graph);
    expect(rows.rows[2].graph.nodes[0].config.captcha).toEqual(policy);
    expect(rows.rows[3].graph.nodes[0].config.captcha).toEqual({
      enabled: false,
    });
    expect(rows.rows[3].graph.nodes[1].name).toBe(
      "An owner's unpublished edit",
    );
    const subscription = (
      await db.query<{ version_id: string }>(
        "select version_id from remodel_workflow_trigger_subscriptions",
      )
    ).rows[0];
    expect(subscription.version_id).toBe(rows.rows[2].id);
    expect(
      (
        await db.query<{ result: { result: string } }>(sql, [
          org,
          workflowId,
          policy,
        ])
      ).rows[0].result.result,
    ).toBe("unchanged");
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int as count from remodel_workflow_versions",
        )
      ).rows[0].count,
    ).toBe(4);
    const privileges = await db.query<{ anon: boolean; member: boolean }>(
      "select has_function_privilege('anon','remodel_import_workflow_intake_captcha(uuid,uuid,jsonb)','execute') as anon,has_function_privilege('authenticated','remodel_import_workflow_intake_captcha(uuid,uuid,jsonb)','execute') as member",
    );
    expect(privileges.rows[0]).toEqual({ anon: false, member: false });
  } finally {
    await db.close();
  }
});
