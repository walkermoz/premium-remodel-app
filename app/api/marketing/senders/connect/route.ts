import { cookies } from "next/headers";
import { apiError, appOrigin, requireUser } from "@/lib/auth";
import { googleMailAuthorization, googleMailCookie } from "@/lib/google-mail";
import { requireOrganizationCapability } from "@/lib/organization-permissions";
import { requireWorkspaceTabs } from "@/lib/workspace-tab-access-server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    await requireWorkspaceTabs(user, "Marketing");
    await requireOrganizationCapability(user, "marketing.manage");
    await requireOrganizationCapability(user, "connections.manage");
    const { url, cookie } = googleMailAuthorization(request, user, "marketing");
    (await cookies()).set(googleMailCookie, cookie, {
      httpOnly: true,
      secure: new URL(appOrigin(request)).protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 10 * 60,
      priority: "high",
    });
    return Response.redirect(url, 302);
  } catch (error) {
    return apiError(error);
  }
}
