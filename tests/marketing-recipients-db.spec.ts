import { test, expect } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
const org = "11111111-1111-4111-8111-111111111111";
const campaign = "22222222-2222-4222-8222-222222222222";
async function setup() {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create table remodel_marketing_campaigns(id uuid primary key,organization_id uuid,mode text,state text,updated_at timestamptz default now());
 create table remodel_marketing_subscribers(organization_id uuid,email text,status text,consent_source text,unsubscribe_token text,primary key(organization_id,email));
 create table remodel_marketing_deliveries(id uuid primary key default gen_random_uuid(),organization_id uuid,campaign_id uuid,recipient_email text,recipient_name text,fields jsonb,state text,body text,approved_at timestamptz,unique(campaign_id,recipient_email));
 insert into remodel_marketing_campaigns(id,organization_id,mode,state)values('${campaign}','${org}','individual','completed');
 insert into remodel_marketing_deliveries(organization_id,campaign_id,recipient_email,state,body)values('${org}','${campaign}','keep@example.com','sent','Keep original');
 insert into remodel_marketing_subscribers(organization_id,email,status)values('${org}','stop@gmail.com','unsubscribed');`);
  await db.exec(
    await readFile(
      "supabase/migrations/202612060001_marketing_format_and_recipients.sql",
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612150001_marketing_large_campaigns.sql",
      "utf8",
    ),
  );
  return db;
}
test("append is atomic, suppresses opted-out aliases and preserves existing emails", async () => {
  const db = await setup();
  try {
    const rows = [
      "KEEP@example.com",
      "new@example.com",
      "NEW@example.com",
      "s.t.o.p+tag@googlemail.com",
    ].map((email) => ({ email, fields: { company_name: "New company" } }));
    const result = await db.query<{
      result: { added: number; duplicates: number; suppressed: number };
    }>("select remodel_append_marketing_recipients($1,$2,$3::jsonb) result", [
      org,
      campaign,
      JSON.stringify(rows),
    ]);
    expect(result.rows[0].result).toEqual({
      added: 1,
      duplicates: 2,
      suppressed: 1,
    });
    expect(
      (
        await db.query<{ allowed: boolean }>(
          "select has_function_privilege('authenticated', 'public.remodel_append_marketing_recipients(uuid,uuid,jsonb)', 'execute') allowed",
        )
      ).rows[0].allowed,
    ).toBe(false);
    expect(
      (
        await db.query<{ position: number }>(
          "select position from remodel_marketing_deliveries where recipient_email='new@example.com'",
        )
      ).rows[0].position,
    ).toBe(2);
    const deliveries = await db.query<{
      recipient_email: string;
      body: string;
      state: string;
    }>(
      "select recipient_email,body,state from remodel_marketing_deliveries order by recipient_email",
    );
    expect(deliveries.rows).toEqual([
      {
        recipient_email: "keep@example.com",
        body: "Keep original",
        state: "sent",
      },
      {
        recipient_email: "new@example.com",
        body: null,
        state: "needs_generation",
      },
    ]);
    expect(
      (
        await db.query<{ state: string }>(
          "select state from remodel_marketing_campaigns",
        )
      ).rows[0].state,
    ).toBe("draft");
    await expect(
      db.query("select remodel_append_marketing_recipients($1,$2,$3::jsonb)", [
        "33333333-3333-4333-8333-333333333333",
        campaign,
        JSON.stringify(rows),
      ]),
    ).rejects.toThrow("Individual campaign not found");
  } finally {
    await db.close();
  }
});
test("campaign cap rolls back the entire append without orphan subscribers", async () => {
  const db = await setup();
  try {
    await db.exec(
      `insert into remodel_marketing_deliveries(organization_id,campaign_id,recipient_email,state) select '${org}','${campaign}','person'||n||'@example.com','sent' from generate_series(1,1498)n`,
    );
    const rows = ["first@example.com", "second@example.com"].map((email) => ({
      email,
      fields: {},
    }));
    await expect(
      db.query("select remodel_append_marketing_recipients($1,$2,$3::jsonb)", [
        org,
        campaign,
        JSON.stringify(rows),
      ]),
    ).rejects.toThrow("1500 contacts");
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int count from remodel_marketing_deliveries",
        )
      ).rows[0].count,
    ).toBe(1499);
    expect(
      (
        await db.query<{ count: number }>(
          "select count(*)::int count from remodel_marketing_subscribers where email='first@example.com'",
        )
      ).rows[0].count,
    ).toBe(0);
  } finally {
    await db.close();
  }
});
