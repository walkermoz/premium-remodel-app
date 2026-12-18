// No production database or DNS requests: every database operation and proof
// lookup is intercepted with two isolated companies.
import assert from "node:assert/strict";
import {
  websiteProof,
  type PublicSource,
} from "../../lib/public-source-policy";
const orgA = "10000000-0000-4000-8000-000000000001";
const orgB = "10000000-0000-4000-8000-000000000002";
const row: PublicSource = {
  id: "20000000-0000-4000-8000-000000000001",
  organization_id: orgA,
  origin: "https://acme.example",
  verification_token: "secret-proof",
  verified_at: null,
  enabled: false,
  legacy_default: true,
  legacy_delivery: false,
};
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: "https://source-db.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key",
});
const rows = [row];
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  assert.equal(
    url.hostname,
    "source-db.test",
    "No external request is allowed",
  );
  assert.ok(url.pathname.endsWith("remodel_public_sources"));
  const selected = rows.filter((candidate) =>
    [...url.searchParams].every(([field, value]) => {
      if (value.startsWith("eq."))
        return (
          String(candidate[field as keyof PublicSource]) === value.slice(3)
        );
      if (value === "not.is.null")
        return candidate[field as keyof PublicSource] != null;
      return true;
    }),
  );
  if (request.method === "PATCH") {
    assert.ok(
      url.searchParams.has("organization_id"),
      "Mutations must be tenant-scoped",
    );
    const update = await request.json();
    selected.forEach((candidate) => Object.assign(candidate, update));
  }
  return Response.json(
    request.headers.get("accept")?.includes("vnd.pgrst.object")
      ? selected[0] || null
      : selected,
  );
};
const {
  changePublicSource,
  publicSourceOrganization,
  resolveWebsiteSource,
  listPublicSources,
} = await import("../../lib/public-sources");
let dnsCalls = 0;
await assert.rejects(
  changePublicSource(orgB, row.id, "verify", async () => {
    dnsCalls++;
    return [[websiteProof(row).value]];
  }),
  /not found/,
);
assert.equal(dnsCalls, 0);
await assert.rejects(
  changePublicSource(orgA, row.id, "verify", async () => [
    ["another-organization-proof"],
  ]),
  /does not match/,
);
assert.equal(row.verified_at, null);
assert.equal(await resolveWebsiteSource(row.origin, row.id), null);
await changePublicSource(orgA, row.id, "verify", async (name) => {
  assert.equal(name, "_servicebuddy.acme.example");
  return [[websiteProof(row).value]];
});
assert.ok(row.verified_at);
assert.equal(row.enabled, true);
assert.equal(
  (await resolveWebsiteSource(row.origin, row.id))?.organization_id,
  orgA,
);
assert.equal(await resolveWebsiteSource("https://other.example", row.id), null);
assert.equal(await publicSourceOrganization(row.id), orgA);
assert.deepEqual(await listPublicSources(orgB), []);
await assert.rejects(changePublicSource(orgB, row.id, "disable"), /not found/);
await changePublicSource(orgA, row.id, "disable");
assert.equal(await publicSourceOrganization(row.id), undefined);
assert.equal(await resolveWebsiteSource(row.origin, row.id), null);
console.log(
  "Website proof, exact origin routing, tenant ownership, disable and public sign-in scope passed.",
);
