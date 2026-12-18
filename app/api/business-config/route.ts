import { apiError, checkOrigin, requireUser } from "@/lib/auth";
import {
  businessConfigSchema,
  getBusinessConfig,
  saveBusinessConfig,
} from "@/lib/business-config";
import { requireOrganizationCapability } from "@/lib/organization-permissions";

import {
  mergeBusinessConfigPatch,
  businessConfigUpdateCapabilities,
} from "@/lib/business-config-update";

export async function GET() {
  try {
    const user = await requireUser();
    return Response.json(await getBusinessConfig(user), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}

async function update(request: Request, partial: boolean) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    const current = await getBusinessConfig(user);
    const body = await request.json();
    const input = partial
      ? mergeBusinessConfigPatch(current, body)
      : businessConfigSchema.parse(body);
    for (const capability of businessConfigUpdateCapabilities(current, input))
      await requireOrganizationCapability(user, capability);
    return Response.json(await saveBusinessConfig(user, input));
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  return update(request, false);
}
export async function PATCH(request: Request) {
  return update(request, true);
}
