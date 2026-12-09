import { apiError, requireUser } from "@/lib/auth";
import { privateGoogleCalendarEvents } from "@/lib/google-calendar";

export const runtime = "nodejs";
export async function GET() {
  try {
    const user = await requireUser();
    // No profile/organization selector: even an administrator can only read their own cache.
    return Response.json(
      { events: await privateGoogleCalendarEvents(user) },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
