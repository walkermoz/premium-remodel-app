import { expect, test } from "@playwright/test";
import {
  googleMailState,
  googleMailCallbackRelay,
} from "../lib/google-mail-origin";

const canonical = "https://servicebuddy-ui.vercel.app";
const dashboard = "https://dashboard.premiumremodel.com";
const nonce = "x".repeat(43);

test("canonical Gmail callback returns dashboard OAuth responses to its host-only cookie", () => {
  const state = googleMailState(nonce, dashboard, canonical, dashboard);
  const callback = new URL("/api/google-mail/callback", canonical);
  callback.search = new URLSearchParams({
    code: "google-code",
    state,
    extra: "discard-me",
  }).toString();
  const relay = googleMailCallbackRelay(
    callback.href,
    canonical,
    canonical,
    dashboard,
  )!;
  expect(relay.origin).toBe(dashboard);
  expect(relay.pathname).toBe("/api/google-mail/callback");
  expect(relay.searchParams.get("code")).toBe("google-code");
  expect(relay.searchParams.get("state")).toBe(state);
  expect(relay.searchParams.has("extra")).toBe(false);
  expect(
    googleMailCallbackRelay(relay.href, dashboard, canonical, dashboard),
  ).toBeNull();
});

test("the callback cannot relay to an untrusted host or loop on canonical and legacy flows", () => {
  expect(() =>
    googleMailState(nonce, "https://attacker.example", canonical, dashboard),
  ).toThrow("main workspace");
  for (const target of [
    "https://attacker.example",
    dashboard + ".attacker.example",
    dashboard + "/path",
    "javascript:alert(1)",
  ]) {
    const state = `${nonce}.${Buffer.from(target).toString("base64url")}`;
    expect(
      googleMailCallbackRelay(
        `${canonical}/api/google-mail/callback?code=code&state=${state}`,
        canonical,
        canonical,
        dashboard,
      ),
    ).toBeNull();
  }
  const state = googleMailState(nonce, canonical, canonical, dashboard);
  expect(
    googleMailCallbackRelay(
      `${canonical}/api/google-mail/callback?state=${state}`,
      canonical,
      canonical,
      dashboard,
    ),
  ).toBeNull();
  expect(
    googleMailCallbackRelay(
      `${canonical}/api/google-mail/callback?state=${nonce}`,
      canonical,
      canonical,
      dashboard,
    ),
  ).toBeNull();
});

test("denied Gmail permission returns to the same trusted origin without exchanging a code", () => {
  const state = googleMailState(nonce, dashboard, canonical, dashboard);
  const relay = googleMailCallbackRelay(
    `${canonical}/api/google-mail/callback?error=access_denied&state=${state}`,
    canonical,
    canonical,
    dashboard,
  )!;
  expect(relay.origin).toBe(dashboard);
  expect(relay.searchParams.get("error")).toBe("access_denied");
  expect(relay.searchParams.has("code")).toBe(false);
});
