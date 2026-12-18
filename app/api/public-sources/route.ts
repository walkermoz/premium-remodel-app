import { z } from "zod";
import { apiError, checkOrigin, limitAttempts, requireUser } from "@/lib/auth";
import { requireOrganizationCapability } from "@/lib/organization-permissions";
import {
  changePublicSource,
  createPublicSource,
  listPublicSources,
} from "@/lib/public-sources";

export const runtime = "nodejs";
export async function GET() {
  try {
    const user = await requireUser();
    await requireOrganizationCapability(user, "business.manage");
    return Response.json(await listPublicSources(user.organizationId), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireOrganizationCapability(user, "business.manage");
    await limitAttempts(`website-sources:${user.id}`, 20);
    const input = z
      .object({ origin: z.string().max(300) })
      .parse(await request.json());
    return Response.json(
      await createPublicSource(user.organizationId, user.id, input.origin),
      { status: 201 },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireOrganizationCapability(user, "business.manage");
    await limitAttempts(`website-sources:${user.id}`, 20);
    const input = z
      .object({ id: z.uuid(), action: z.enum(["verify", "enable", "disable"]) })
      .parse(await request.json());
    return Response.json(
      await changePublicSource(user.organizationId, input.id, input.action),
    );
  } catch (error) {
    return apiError(error);
  }
}
