import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import ts from "typescript";
import { z } from "zod";

// Execute the real route with isolated identity/storage/provider boundaries.
// This exercises authorization without database credentials or provider calls.
function generationRoute(options: {
  manage: boolean;
  tab: boolean;
  enabled?: boolean;
}) {
  const user = {
    organizationId: "isolated-generation-organization",
    group: "admin",
  };
  const config = {
    modules: { imageGeneration: options.enabled !== false },
    rolePermissions: { admin: options.manage ? ["generation.manage"] : [] },
  };
  const saved: Array<{ user: typeof user; model: string }> = [];
  let catalogCalls = 0;
  class HttpError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  const dependencies: Record<string, unknown> = {
    zod: { z },
    "@/lib/auth": {
      HttpError,
      checkOrigin: () => {},
      requireUser: async () => user,
      apiError: (error: HttpError) =>
        Response.json(
          { error: error.message },
          { status: error.status || 500 },
        ),
    },
    "@/lib/business-config": { getBusinessConfig: async () => config },
    "@/lib/workspace-tab-access": {
      canOpenWorkspaceTab: () => config.modules.imageGeneration && options.tab,
    },
    "@/lib/organization-permissions": {
      requireOrganizationCapability: async (
        _user: unknown,
        capability: string,
      ) => {
        expect(capability).toBe("generation.manage");
        if (!options.manage) throw new HttpError(403, "Permission required");
        if (!config.modules.imageGeneration)
          throw new HttpError(409, "Module disabled");
      },
    },
    "@/lib/generation-server": {
      availableGenerationModels: async () => {
        catalogCalls++;
        return [
          {
            id: "fixture-model",
            name: "Fixture model",
            providerMetadata: "not-public",
          },
        ];
      },
      getGenerationDefault: async (actor: typeof user) => {
        expect(actor.organizationId).toBe(user.organizationId);
        return "fixture-model";
      },
      saveGenerationDefault: async (actor: typeof user, model: string) => {
        saved.push({ user: actor, model });
      },
    },
  };
  const source = readFileSync("app/api/generate/config/route.ts", "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const routeModule = {
    exports: {} as {
      GET(): Promise<Response>;
      PATCH(request: Request): Promise<Response>;
    },
  };
  new Function("require", "module", "exports", compiled)(
    (id: string) => {
      if (!(id in dependencies))
        throw new Error(`Unexpected route dependency: ${id}`);
      return dependencies[id];
    },
    routeModule,
    routeModule.exports,
  );
  return {
    route: routeModule.exports,
    saved,
    catalogCalls: () => catalogCalls,
  };
}

const update = (model = "fixture-model") =>
  new Request("http://localhost/api/generate/config", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ defaultModel: model }),
  });

test("generation managers configure company defaults while their Generate tab is hidden", async () => {
  const fixture = generationRoute({ manage: true, tab: false });
  const response = await fixture.route.GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toMatchObject({
    models: [{ id: "fixture-model", name: "Fixture model" }],
    defaultModel: "fixture-model",
  });
  expect((await fixture.route.PATCH(update())).status).toBe(200);
  expect(fixture.saved).toEqual([
    {
      user: {
        organizationId: "isolated-generation-organization",
        group: "admin",
      },
      model: "fixture-model",
    },
  ]);
});

test("hidden-tab users without management permission cannot inspect or change model defaults", async () => {
  const fixture = generationRoute({ manage: false, tab: false });
  expect((await fixture.route.GET()).status).toBe(403);
  expect((await fixture.route.PATCH(update())).status).toBe(403);
  expect(fixture.catalogCalls()).toBe(0);
  expect(fixture.saved).toEqual([]);
});

test("Generate tab access reads the public catalog but never grants configuration writes", async () => {
  const fixture = generationRoute({ manage: false, tab: true });
  const response = await fixture.route.GET();
  expect(response.status).toBe(200);
  const payload = await response.json();
  expect(payload.models).toEqual([
    { id: "fixture-model", name: "Fixture model" },
  ]);
  expect(Object.keys(payload).sort()).toEqual([
    "configured",
    "defaultModel",
    "models",
  ]);
  expect((await fixture.route.PATCH(update())).status).toBe(403);
  expect(fixture.saved).toEqual([]);
});

test("disabled generation and unavailable models still cannot be configured", async () => {
  const disabled = generationRoute({
    manage: true,
    tab: false,
    enabled: false,
  });
  expect((await disabled.route.GET()).status).toBe(403);
  expect((await disabled.route.PATCH(update())).status).toBe(409);
  expect(disabled.catalogCalls()).toBe(0);
  const enabled = generationRoute({ manage: true, tab: false });
  expect((await enabled.route.PATCH(update("unavailable-model"))).status).toBe(
    400,
  );
  expect(enabled.saved).toEqual([]);
});
