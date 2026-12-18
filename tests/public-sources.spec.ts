import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import {
  matchesWebsiteProof,
  normalizeWebsiteOrigin,
  verifiedSourceForOrigin,
  websiteProof,
  type PublicSource,
} from "../lib/public-source-policy";
import { requestsBackgroundLeadDelivery } from "../lib/website-lead-delivery";

const first = "10000000-0000-4000-8000-000000000001";
const second = "10000000-0000-4000-8000-000000000002";
const source: PublicSource = {
  id: "20000000-0000-4000-8000-000000000001",
  organization_id: first,
  origin: "https://acme.example",
  verification_token: "proof-one",
  verified_at: "2026-12-18T12:00:00Z",
  enabled: true,
  legacy_default: false,
  legacy_delivery: false,
};

test("server proof verification and public source lookup remain tenant-scoped", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--conditions=react-server",
      "--import=tsx",
      path.resolve("tests/fixtures/public-source-runner.ts"),
    ],
    { cwd: process.cwd(), timeout: 30000 },
  );
  expect(stdout).toContain(
    "tenant ownership, disable and public sign-in scope passed",
  );
});

test("public websites require exact HTTPS origins and never accept local/IP targets", () => {
  expect(normalizeWebsiteOrigin("https://ACME.example/")).toBe(source.origin);
  for (const value of [
    "http://acme.example",
    "https://127.0.0.1",
    "https://2130706433",
    "https://[::1]",
    "https://localhost",
    "https://a.local",
    "https://user@acme.example",
    "https://acme.example/path",
    "https://acme.example:8443",
    "https://acme.example?x=y",
  ])
    expect(() => normalizeWebsiteOrigin(value)).toThrow();
});

test("DNS ownership proof belongs to one source and company, including split TXT records", () => {
  const proof = websiteProof(source);
  expect(proof.name).toBe("_servicebuddy.acme.example");
  expect(
    matchesWebsiteProof(source, [
      [proof.value.slice(0, 15), proof.value.slice(15)],
    ]),
  ).toBe(true);
  expect(matchesWebsiteProof({ ...source, id: second }, [[proof.value]])).toBe(
    false,
  );
  expect(
    matchesWebsiteProof(
      { ...source, verification_token: "other-company-proof" },
      [[proof.value]],
    ),
  ).toBe(false);
});

test("source resolution cannot fall into a different company or an unverified website", () => {
  const another = {
    ...source,
    id: second,
    organization_id: second,
    origin: "https://cedar.example",
  };
  const rows = [source, another];
  expect(
    verifiedSourceForOrigin(rows, source.origin, source.id)?.organization_id,
  ).toBe(first);
  expect(
    verifiedSourceForOrigin(rows, another.origin, another.id)?.organization_id,
  ).toBe(second);
  expect(verifiedSourceForOrigin(rows, another.origin, source.id)).toBeNull();
  expect(verifiedSourceForOrigin(rows, source.origin)).toBeNull();
  expect(
    verifiedSourceForOrigin(
      [{ ...source, verified_at: null }],
      source.origin,
      source.id,
    ),
  ).toBeNull();
  expect(
    verifiedSourceForOrigin(
      [{ ...source, enabled: false }],
      source.origin,
      source.id,
    ),
  ).toBeNull();
  expect(
    verifiedSourceForOrigin(
      [{ ...source, legacy_default: true }],
      source.origin,
    )?.organization_id,
  ).toBe(first);
  expect(
    verifiedSourceForOrigin(
      [
        { ...source, legacy_default: true },
        {
          ...source,
          id: second,
          organization_id: second,
          legacy_default: true,
        },
      ],
      source.origin,
    ),
  ).toBeNull();
  expect(
    requestsBackgroundLeadDelivery({
      url: "https://app.example/api/leads?background_delivery=1",
      origin: another.origin,
      organizationId: second,
      primaryOrganizationId: first,
      fromPortal: false,
      verifiedLegacySource: true,
    }),
  ).toBe(false);
});

test("website source migration scopes grandfathered integration and enforces tenant RLS", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role authenticated; create role anon; create role service_role; create table public.organizations(id uuid primary key); create table public.profiles(id uuid primary key); create table public.remodel_agreement_templates(organization_id uuid, template_key text, source_type text); create function public.remodel_current_member() returns table(organization_id uuid) language sql as $$ select nullif(current_setting('test.organization', true), '')::uuid $$; insert into organizations values ('${first}'),('${second}'); insert into remodel_agreement_templates values ('${first}','premium_remodel_master_services_agreement','legacy_premium_msa');`,
    );
    await db.exec(
      await readFile(
        "supabase/migrations/202612180002_public_sources.sql",
        "utf8",
      ),
    );
    const seeded = await db.query<{ organization_id: string; origin: string }>(
      "select organization_id,origin from remodel_public_sources",
    );
    expect(seeded.rows).toHaveLength(5);
    expect(
      (
        await db.query<{ organization_id: string }>(
          "select organization_id from remodel_website_delivery_config",
        )
      ).rows,
    ).toEqual([]);
    await db.query(
      "insert into remodel_website_delivery_config(organization_id,url) values ($1,$2)",
      [first, "https://hooks.example/intake"],
    );
    expect(seeded.rows.every((row) => row.organization_id === first)).toBe(
      true,
    );
    await db.exec(
      `insert into remodel_public_sources(id,organization_id,origin,verification_token,enabled,verified_at) values ('${source.id}','${second}','https://cedar.example','proof',true,now()); set role authenticated; select set_config('test.organization','${second}',false);`,
    );
    const scoped = await db.query<{ organization_id: string }>(
      "select organization_id from remodel_public_sources",
    );
    expect(scoped.rows).toEqual([{ organization_id: second }]);
    await expect(
      db.query("select * from remodel_website_delivery_config"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.exec("update remodel_public_sources set enabled=false"),
    ).rejects.toThrow(/permission denied/);
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("ambiguous legacy template registration never creates a default company", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role authenticated; create role anon; create role service_role; create table public.organizations(id uuid primary key); create table public.profiles(id uuid primary key); create table public.remodel_agreement_templates(organization_id uuid, template_key text, source_type text); create function public.remodel_current_member() returns table(organization_id uuid) language sql as $$ select null::uuid $$; insert into organizations values ('${first}'),('${second}'); insert into remodel_agreement_templates values ('${first}','premium_remodel_master_services_agreement','legacy_premium_msa'),('${second}','premium_remodel_master_services_agreement','legacy_premium_msa');`,
    );
    await db.exec(
      await readFile(
        "supabase/migrations/202612180002_public_sources.sql",
        "utf8",
      ),
    );
    expect(
      (await db.query("select * from remodel_public_sources")).rows,
    ).toEqual([]);
  } finally {
    await db.close();
  }
});
