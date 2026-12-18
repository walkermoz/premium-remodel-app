import { apiError, checkOrigin, requireUser, HttpError } from "@/lib/auth";
import {
  businessConfigSchema,
  getBusinessConfig,
  saveBusinessConfig,
} from "@/lib/business-config";
import { requireOrganizationCapability } from "@/lib/organization-permissions";

import {
  invalidBrandChange,
  versionLegalChanges,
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
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 1_000_000)
      throw new HttpError(413, "Settings are too large to save.");
    const body = JSON.parse(raw);
    const input = partial
      ? mergeBusinessConfigPatch(current, body)
      : businessConfigSchema.parse({
          customFields: current.customFields,
          portal: current.portal,
          projectTypes: current.projectTypes,
          legalDocuments: current.legalDocuments,
          communications: current.communications,
          ...body,
        });
    input.savedAt = current.savedAt;
    for (const capability of businessConfigUpdateCapabilities(current, input))
      await requireOrganizationCapability(user, capability);
    if (invalidBrandChange(current, input))
      throw new HttpError(
        400,
        "Upload your logo or banner in Branding so it works in documents and email.",
      );
    const problem = versionLegalChanges(current, input);
    if (problem) throw new HttpError(409, problem);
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
