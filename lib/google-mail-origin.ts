import { allowedBrowserOrigin } from "./request-origin-policy";

/** Route back to the exact trusted browser origin that owns the OAuth cookie. */
export function googleMailState(
  nonce: string,
  origin: string,
  canonical: string,
  additional = "",
) {
  if (!allowedBrowserOrigin(origin, canonical, additional))
    throw new Error("Open the main workspace before connecting Gmail.");
  return `${nonce}.${Buffer.from(origin).toString("base64url")}`;
}

/** Google still uses the registered canonical callback; aliases need no new Cloud URI. */
export function googleMailCallbackRelay(
  requestUrl: string,
  currentOrigin: string,
  canonical: string,
  additional = "",
) {
  if (currentOrigin !== canonical) return null;
  const incoming = new URL(requestUrl);
  const state = incoming.searchParams.get("state") || "";
  const parts = state.split(".");
  if (
    parts.length !== 2 ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(parts[0]) ||
    !/^[A-Za-z0-9_-]{1,512}$/.test(parts[1])
  )
    return null;
  const origin = Buffer.from(parts[1], "base64url").toString("utf8");
  if (
    origin === currentOrigin ||
    !allowedBrowserOrigin(origin, canonical, additional)
  )
    return null;
  const target = new URL("/api/google-mail/callback", origin);
  for (const key of ["code", "state", "error"] as const) {
    const value = incoming.searchParams.get(key);
    if (value) target.searchParams.set(key, value);
  }
  return target;
}
