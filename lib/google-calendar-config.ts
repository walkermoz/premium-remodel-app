import { allowedBrowserOrigin } from "./request-origin-policy";

/** Keep a client's ID and secret together; never mix separate OAuth clients. */
export function googleCalendarCredentials(
  env: Record<string, string | undefined>,
) {
  const calendarId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim() || "";
  const calendarSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim() || "";
  return calendarId || calendarSecret
    ? { clientId: calendarId, clientSecret: calendarSecret }
    : {
        clientId: env.GOOGLE_GMAIL_CLIENT_ID?.trim() || "",
        clientSecret: env.GOOGLE_GMAIL_CLIENT_SECRET?.trim() || "",
      };
}

/** Keep host-only login/state cookies on the user's explicitly trusted app host. */
export function googleCalendarBrowserOrigin(
  origin: string,
  canonicalOrigin: string,
  additionalOrigins = "",
) {
  return allowedBrowserOrigin(origin, canonicalOrigin, additionalOrigins)
    ? origin
    : canonicalOrigin;
}
