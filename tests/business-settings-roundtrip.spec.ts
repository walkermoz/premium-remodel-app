import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";
import { readFileSync } from "node:fs";
import * as schema from "../lib/business-config-schema";
import * as fields from "../lib/custom-fields";
import * as portal from "../lib/portal-settings";
import * as types from "../lib/types";
import * as projects from "../lib/project-types";
import * as legal from "../lib/legal-document-settings";
import * as updates from "../lib/business-config-update";
import * as messages from "../lib/communications-settings";

test("same-name businesses save independently and a stale write cannot restore old preferences", async () => {
  const original = crypto.randomUUID();
  const second = crypto.randomUUID();
  const rows = new Map<string, Record<string, unknown>>();
  // Exercise the actual PostgREST query builder against an isolated transport.
  const db = createClient("https://database.example", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        const url = new URL(req.url);
        if (url.pathname.endsWith("/organizations"))
          return Response.json({ name: "Premium Remodel" });
        expect(url.pathname).toMatch(/remodel_business_config$/);
        const id = url.searchParams.get("organization_id")?.slice(3);
        const prior = id && rows.get(id);
        if (req.method === "GET") return Response.json(prior ? [prior] : []);
        const body = await req.json();
        if (req.method === "PATCH") {
          expect(id).toBe(body.organization_id);
          if (
            !prior ||
            url.searchParams.get("updated_at") !== "eq." + prior.updated_at
          )
            return Response.json([]);
        } else {
          expect(req.method).toBe("POST");
          if (rows.has(body.organization_id))
            return Response.json({ code: "23505" }, { status: 409 });
        }
        rows.set(body.organization_id, body);
        return Response.json([{ updated_at: body.updated_at }]);
      },
    },
  });
  const dependencies: Record<string, unknown> = {
    "server-only": {},
    "./supabase/server": { supabaseAdmin: () => db },
    "./auth": {
      HttpError: class extends Error {
        constructor(
          public status: number,
          message: string,
        ) {
          super(message);
        }
      },
    },
    "./agreements": {
      premiumAgreementEnabled: (id: string) => id === original,
    },
    "./twilio-connection-store": { hasTwilioConnection: async () => false },
    "./custom-fields": fields,
    "./portal-settings": portal,
    "./project-types": projects,
    "./business-config-schema": schema,
    "./legal-document-settings": legal,
    "./types": types,
    "./business-config-update": updates,
    "./communications-settings": messages,
  };
  const compiled = ts.transpileModule(
    readFileSync("lib/business-config.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const config = {} as typeof import("../lib/business-config");
  new Function("require", "exports", compiled)(
    (name: string) => dependencies[name],
    config,
  );
  const read = config.getBusinessConfigForOrganization;
  const actor = (organizationId: string) =>
    ({ id: crypto.randomUUID(), organizationId }) as Parameters<
      typeof config.saveBusinessConfig
    >[0];
  const first = await read(original);
  const other = await read(second);
  expect(first.profile.name).toEqual(other.profile.name);
  expect(first.legalDocuments.msa).toBeTruthy();
  expect(other.legalDocuments.msa).toBeFalsy();
  expect(other.profile.logoUrl).toBe("");
  expect(other.profile.email).toBe("");
  expect(other.projectTypes.options).toEqual(["General"]);
  await config.saveBusinessConfig(actor(original), first);
  const changes = updates.mergeBusinessConfigPatch(other, {
    communications: { defaultEmailFormat: "text", plainSignature: "Taylor" },
    projectTypes: { options: ["Wiring"], defaultType: "Wiring" },
    portal: { tasks: "shared", workingHours: "Monday only" },
    customFields: {
      fields: [
        { id: crypto.randomUUID(), label: "Dispatch note", target: "quote" },
      ],
    },
  });
  await config.saveBusinessConfig(actor(second), changes);
  const saved = await read(second);
  expect(saved).toMatchObject({ ...changes, savedAt: expect.any(String) });
  expect(await read(original)).toMatchObject(first);
  await expect(
    config.saveBusinessConfig(actor(second), other),
  ).rejects.toMatchObject({ status: 409 });
  await config.saveBusinessConfig(
    actor(second),
    updates.mergeBusinessConfigPatch(saved, {
      portal: { workingHours: "Tuesday" },
    }),
  );
  await expect(
    config.saveBusinessConfig(actor(second), {
      ...saved,
      savedAt: "2001-01-01T00:00:00Z",
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await read(second)).portal.workingHours).toBe("Tuesday");
});
