import { z } from "zod";
import { apiError, checkOrigin, HttpError, requireUser } from "@/lib/auth";
import { getBusinessConfig } from "@/lib/business-config";
import { canOpenWorkspaceTab } from "@/lib/workspace-tab-access";
import {
  availableGenerationModels,
  getGenerationDefault,
  saveGenerationDefault,
} from "@/lib/generation-server";
import { requireOrganizationCapability } from "@/lib/organization-permissions";

export async function GET() {
  try {
    const user = await requireUser();
    const config = await getBusinessConfig(user);
    const canManageDefaults =
      user.group === "owner" ||
      config.rolePermissions[user.group].includes("generation.manage");
    if (
      !config.modules.imageGeneration ||
      (!canManageDefaults &&
        !canOpenWorkspaceTab(config, user.group, "Generate"))
    )
      throw new HttpError(
        403,
        "Image generation is not enabled for this organization.",
      );
    const [models, defaultModel] = await Promise.all([
      availableGenerationModels(),
      getGenerationDefault(user),
    ]);
    return Response.json(
      {
        models: models.map(({ id, name }) => ({ id, name })),
        defaultModel,
        configured: Boolean(process.env.OPENROUTER_API_KEY),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    // Configuring the company default is a capability, independent of whether
    // this role also opens the image-generation workspace tab.
    await requireOrganizationCapability(user, "generation.manage");
    const { defaultModel } = z
      .object({ defaultModel: z.string().min(1).max(150) })
      .strict()
      .parse(await request.json());
    if (
      !(await availableGenerationModels()).some(
        (model) => model.id === defaultModel,
      )
    )
      throw new HttpError(400, "Select an available image model.");
    await saveGenerationDefault(user, defaultModel);
    return Response.json({ defaultModel });
  } catch (error) {
    return apiError(error);
  }
}
