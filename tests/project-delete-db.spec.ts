import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const org = "11111111-1111-4111-8111-111111111111";
const admin = "22222222-2222-4222-8222-222222222222";
const member = "33333333-3333-4333-8333-333333333333";
const project = "44444444-4444-4444-8444-444444444444";
const task = "55555555-5555-4555-8555-555555555555";
const quote = "66666666-6666-4666-8666-666666666666";
const attachment = "77777777-7777-4777-8777-777777777777";

test("project deletion is admin-only, atomic, and preserves the source quote", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table profiles(id uuid primary key, active boolean);
      create table remodel_memberships(organization_id uuid, profile_id uuid, role text, active boolean);
      create table remodel_records(
        id uuid primary key, organization_id uuid, kind text, project_id uuid,
        data jsonb, updated_at text, updated_by uuid,
        unique(organization_id, id),
        foreign key(organization_id, project_id) references remodel_records(organization_id, id)
      );
      create table remodel_agreement_packets(organization_id uuid, project_id uuid);
      insert into profiles values ('${admin}', true), ('${member}', true);
      insert into remodel_memberships values
        ('${org}', '${admin}', 'admin', true), ('${org}', '${member}', 'office', true);
      insert into remodel_records values
        ('${project}', '${org}', 'project', null, '{"name":"Test job"}', 'old', null),
        ('${quote}', '${org}', 'quote', null, '{"linkedProjectId":"${project}","updatedAt":"old"}', 'old', null),
        ('${task}', '${org}', 'task', '${project}', '{"title":"Prep"}', 'old', null),
        ('${attachment}', '${org}', 'attachment', '${project}', '{"path":"${org}/${project}/photo.jpg"}', 'old', null);
    `);
    await db.exec(
      await readFile(
        "supabase/migrations/202612060001_delete_projects.sql",
        "utf8",
      ),
    );
    const remove = (actor: string) =>
      db.query<{ result: string }>(
        "select remodel_delete_project($1,$2,$3) result",
        [org, project, actor],
      );
    await expect(remove(member)).rejects.toThrow(
      "Organization administrator required",
    );
    expect(
      (await db.query("select id from remodel_records")).rows,
    ).toHaveLength(4);
    await db.exec(
      `insert into remodel_agreement_packets values ('${org}', '${project}')`,
    );
    expect((await remove(admin)).rows[0].result).toEqual({
      status: "paperwork",
    });
    await db.exec("delete from remodel_agreement_packets");
    expect((await remove(admin)).rows[0].result).toEqual({
      status: "deleted",
      paths: [`${org}/${project}/photo.jpg`],
    });
    const remaining = await db.query<{
      kind: string;
      data: { linkedProjectId?: string; updatedAt: string };
    }>("select kind,data from remodel_records");
    expect(remaining.rows).toHaveLength(1);
    expect(remaining.rows[0].kind).toBe("quote");
    expect(remaining.rows[0].data.linkedProjectId).toBeUndefined();
    expect(remaining.rows[0].data.updatedAt).not.toBe("old");

    await db.exec(`
      insert into remodel_records values
        ('${project}', '${org}', 'project', null, '{"name":"Paid job"}', 'old', null),
        ('${task}', '${org}', 'activity', '${project}', '{"activityType":"Payment received"}', 'old', null);
    `);
    expect((await remove(admin)).rows[0].result).toEqual({
      status: "payments",
    });
    expect(
      (await db.query("select id from remodel_records where id=$1", [project]))
        .rows,
    ).toHaveLength(1);
  } finally {
    await db.close();
  }
});
