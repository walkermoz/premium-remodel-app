import { calendarBackupAuthorized } from "@/lib/google-calendar-backup-auth";
import { appOrigin } from "@/lib/auth";
import { processGoogleCalendarBackup } from "@/lib/google-calendar";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const secret = process.env.GOOGLE_CALENDAR_CRON_SECRET?.trim() || "";
  if (!calendarBackupAuthorized(request.headers.get("authorization"), secret))
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  try {
    return Response.json(
      await processGoogleCalendarBackup(appOrigin(request)),
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    console.error(
      "Google Calendar backup sync failed",
      error instanceof Error ? error.name : "CalendarBackupError",
    );
    return Response.json(
      { error: "Calendar backup sync could not complete." },
      { status: 500 },
    );
  }
}
