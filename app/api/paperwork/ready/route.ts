import { apiError, checkOrigin, HttpError, requireUser } from "@/lib/auth";
import { requireOrganizationCapability } from "@/lib/organization-permissions";
import { requireWorkspaceTabs } from "@/lib/workspace-tab-access-server";
import { readyQuotePaperwork } from "@/lib/paperwork";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireWorkspaceTabs(user, "Quotes");
    await requireOrganizationCapability(user, "agreements.manage");
    const raw = await request.text();
    if (raw.length > 2000)
      throw new HttpError(413, "Paperwork request is too large.");
    return Response.json(await readyQuotePaperwork(user, JSON.parse(raw)), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}
