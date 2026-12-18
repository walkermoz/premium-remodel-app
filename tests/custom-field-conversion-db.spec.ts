import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("conversion retains quote fields, starts separate project fields, and preserves tenant/role/version guards", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table public.remodel_records(id uuid primary key, organization_id uuid, created_by uuid, updated_by uuid, kind text, project_id uuid, data jsonb, updated_at text);
      create table public.remodel_agreement_packets(organization_id uuid, quote_id uuid, project_id uuid);
      create table public.remodel_client_links(organization_id uuid, project_id uuid, kind text, created_by uuid);
    `);
    await db.exec(
      readFileSync(
        "supabase/migrations/202612180004_internal_custom_field_conversion.sql",
        "utf8",
      ),
    );
    const org = "00000000-0000-4000-8000-000000000001";
    const quote = "00000000-0000-4000-8000-000000000002";
    const actor = "00000000-0000-4000-8000-000000000003";
    const field = "00000000-0000-4000-8000-000000000004";
    const record = {
      id: quote,
      name: "Heating work",
      status: "Draft",
      category: "Heating",
      updatedAt: "2026-12-18T12:00:00Z",
      customFieldValues: { [field]: "Quote-only internal value" },
    };
    await db.query(
      "insert into remodel_records(id,organization_id,kind,data) values($1,$2,'quote',$3)",
      [quote, org, JSON.stringify(record)],
    );
    await db.query(
      "insert into remodel_records(id,organization_id,kind,project_id,data) values(gen_random_uuid(),$1,'scope',$2,$3)",
      [org, quote, JSON.stringify({ title: "Installation", estimate: 100 })],
    );
    const privileges = await db.query<{
      anon: boolean;
      authenticated: boolean;
      service: boolean;
    }>(
      "select has_function_privilege('anon','public.remodel_create_project_from_quote(uuid,uuid,uuid,text)','execute') as anon, has_function_privilege('authenticated','public.remodel_create_project_from_quote(uuid,uuid,uuid,text)','execute') as authenticated,has_function_privilege('service_role','public.remodel_create_project_from_quote(uuid,uuid,uuid,text)','execute') as service",
    );
    expect(privileges.rows[0]).toEqual({
      anon: false,
      authenticated: false,
      service: true,
    });
    await expect(
      db.query("select remodel_create_project_from_quote($1,$2,$3,$4)", [
        field,
        quote,
        actor,
        record.updatedAt,
      ]),
    ).rejects.toThrow("quote_not_found");
    await expect(
      db.query("select remodel_create_project_from_quote($1,$2,$3,'stale')", [
        org,
        quote,
        actor,
      ]),
    ).rejects.toThrow("quote_changed");
    const converted = await db.query<{ result: Record<string, unknown> }>(
      "select remodel_create_project_from_quote($1,$2,$3,$4) as result",
      [org, quote, actor, record.updatedAt],
    );
    const project = converted.rows[0].result;
    expect(project).not.toHaveProperty("customFieldValues");
    expect(project).toMatchObject({
      sourceQuoteId: quote,
      name: "Heating work",
      category: "Heating",
      status: "Planning",
    });
    const retained = await db.query<{ data: typeof record }>(
      "select data from remodel_records where id=$1",
      [quote],
    );
    expect(retained.rows[0].data.customFieldValues).toEqual(
      record.customFieldValues,
    );
    const duplicate = await db.query<{ result: Record<string, unknown> }>(
      "select remodel_create_project_from_quote($1,$2,$3,$4) as result",
      [org, quote, actor, record.updatedAt],
    );
    expect(duplicate.rows[0].result.id).toBe(project.id);
    const copied = await db.query<{ count: number }>(
      "select count(*)::int as count from remodel_records where kind='scope' and project_id=$1",
      [project.id],
    );
    expect(copied.rows[0].count).toBe(1);
    const links = await db.query<{ count: number }>(
      "select count(*)::int as count from remodel_client_links where project_id=$1",
      [project.id],
    );
    expect(links.rows[0].count).toBe(1);
  } finally {
    await db.close();
  }
});
