const googleApi = "https://www.googleapis.com/calendar/v3";
const timeoutMs = 15_000;

export class GoogleCalendarError extends Error {
  constructor(
    message: string,
    public status?: number,
    public reason?: string,
  ) {
    super(message);
    this.name = "GoogleCalendarError";
  }
}

export function calendarApiFailure(status: number, body: unknown) {
  const error = (
    body as {
      error?: {
        message?: string;
        errors?: { reason?: string }[];
        details?: { reason?: string }[];
      };
    } | null
  )?.error;
  const reasons = [...(error?.errors || []), ...(error?.details || [])].map(
    (entry) => entry.reason || "",
  );
  const reason = reasons.find(Boolean) || "";
  const retryable =
    status === 429 ||
    status >= 500 ||
    reasons.some((r) =>
      ["rateLimitExceeded", "userRateLimitExceeded", "backendError"].includes(
        r,
      ),
    );
  const reconnect =
    status === 401 ||
    reasons.some((r) =>
      [
        "authError",
        "insufficientPermissions",
        "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
      ].includes(r),
    );
  const message = reconnect
    ? "Google Calendar permission is missing or expired. Reconnect Google Calendar and approve calendar access."
    : retryable
      ? "Google Calendar is temporarily busy or rate-limited. Your account is still connected; try Sync now again shortly."
      : reasons.some((r) =>
            ["accessNotConfigured", "SERVICE_DISABLED"].includes(r),
          )
        ? "The Google Calendar API needs to be enabled for this app before the schedule can sync."
        : error?.message
          ? `Google Calendar could not sync: ${error.message.replace(/[\r\n]+/g, " ").slice(0, 240)}`
          : "Google Calendar could not sync. Your account is still connected; try Sync now again.";
  return { message, reason, retryable };
}

/** Retry only requests that cannot duplicate calendars or events. */
function safeToRetry(path: string, init: RequestInit) {
  if (["GET", "PUT", "DELETE"].includes(init.method || "GET")) return true;
  if (
    init.method !== "POST" ||
    !path.endsWith("/events") ||
    typeof init.body !== "string"
  )
    return false;
  try {
    return typeof JSON.parse(init.body).id === "string";
  } catch {
    return false;
  }
}

export async function googleCalendarRequest(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  fetcher: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher(`${googleApi}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
      signal: init.signal || AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return response.status === 204 ? null : response.json();
    const body = await response.json().catch(() => null);
    const failure = calendarApiFailure(response.status, body);
    if (failure.retryable && safeToRetry(path, init) && attempt < 2) {
      await wait(attempt === 0 ? 250 : 750);
      continue;
    }
    console.warn("Google Calendar request failed", {
      operation: path.includes("/events") ? "events" : "calendars",
      method: init.method || "GET",
      status: response.status,
      reason: failure.reason,
      message: failure.message,
    });
    throw new GoogleCalendarError(
      failure.message,
      response.status,
      failure.reason,
    );
  }
}
