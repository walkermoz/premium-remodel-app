import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import {
  connectGoogleCalendar,
  googleCalendarOAuthCookie,
  googleCalendarOrigin,
} from "@/lib/google-calendar";

export const runtime = "nodejs";
export const maxDuration = 60;

function settingsUrl(request: Request, result: string) {
  const url = new URL(googleCalendarOrigin(request));
  url.search = new URLSearchParams({
    view: "Settings",
    calendar: result,
  }).toString();
  url.hash = "account";
  return url;
}

export async function GET(request: Request) {
  const jar = await cookies();
  const stateCookie = jar.get(googleCalendarOAuthCookie)?.value || "";
  jar.delete(googleCalendarOAuthCookie);
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    if (url.searchParams.get("error"))
      return Response.redirect(settingsUrl(request, "denied"), 302);
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    if (!code || !state || !stateCookie)
      return Response.redirect(settingsUrl(request, "expired"), 302);
    await connectGoogleCalendar(request, user, code, state, stateCookie);
    return Response.redirect(settingsUrl(request, "connected"), 302);
  } catch {
    return Response.redirect(settingsUrl(request, "error"), 302);
  }
}
