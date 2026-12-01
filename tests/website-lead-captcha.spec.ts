import { test, expect } from "@playwright/test";
import { verifyWebsiteLeadCaptcha } from "@/lib/website-lead-captcha";
import { parseWebsiteLead } from "@/lib/website-lead-input";

const config = {
  enabled: "true",
  secret: "private-test-fixture",
  deploymentEnvironment: "preview",
  allowedHostnames: ["www.premiumremodel.com"],
};
const input = { token: "fresh-token", hostname: "www.premiumremodel.com" };
const proof = { success: true, hostname: input.hostname, action: "lead_form" };
const response =
  (body: unknown, status = 200) =>
  async () =>
    Response.json(body, { status });

test("disabled rollout does not call Cloudflare; enabling without a secret fails closed", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    throw new Error("Must not call");
  };
  expect(await verifyWebsiteLeadCaptcha(input, {}, request)).toEqual({
    ok: true,
  });
  expect(
    await verifyWebsiteLeadCaptcha(input, { enabled: "true" }, request),
  ).toMatchObject({ ok: false, status: 503 });
  expect(calls).toBe(0);
});

test("production rejects all published dummy secrets", async () => {
  for (const prefix of ["1", "2", "3"]) {
    const result = await verifyWebsiteLeadCaptcha(input, {
      ...config,
      deploymentEnvironment: "production",
      secret: `${prefix}x0000000000000000000000000000000AA`,
    });
    expect(result).toMatchObject({ ok: false, status: 503 });
  }
});

test("missing, malformed, oversized and blank tokens are rejected without a verification request", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    return Response.json(proof);
  };
  for (const token of [
    undefined,
    null,
    12,
    {},
    [],
    "",
    "   ",
    "x".repeat(2049),
  ])
    expect(
      await verifyWebsiteLeadCaptcha({ ...input, token }, config, request),
    ).toMatchObject({ ok: false, status: 400 });
  expect(calls).toBe(0);
});

test("a valid proof uses only the server secret, a bounded request and the fixed Siteverify URL", async () => {
  let calls = 0;
  const result = await verifyWebsiteLeadCaptcha(
    input,
    config,
    async (url, options) => {
      calls++;
      expect(url).toBe(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      );
      expect(options?.redirect).toBe("error");
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.parse(options?.body as string)).toEqual({
        secret: config.secret,
        response: input.token,
      });
      return Response.json(proof);
    },
  );
  expect(result).toEqual({ ok: true });
  expect(calls).toBe(1);
});

test("forged, expired, reused, wrong-host and wrong-action proofs cannot authorize a lead", async () => {
  for (const body of [
    { ...proof, success: false, "error-codes": ["timeout-or-duplicate"] },
    { ...proof, success: "true" },
    { ...proof, hostname: "attacker.example" },
    { ...proof, hostname: "premiumremodel.com.attacker.example" },
    { ...proof, action: "another_form" },
    { success: true },
  ])
    expect(
      await verifyWebsiteLeadCaptcha(input, config, response(body)),
    ).toMatchObject({ ok: false, status: 400 });
});

test("HTTP errors, malformed responses, network failures and timeouts fail closed", async () => {
  for (const request of [
    response(proof, 503),
    response(null),
    async () => new Response("not json"),
    async () => {
      throw new TypeError("Network failed");
    },
    async () => {
      throw new DOMException("Timeout", "TimeoutError");
    },
  ])
    expect(
      await verifyWebsiteLeadCaptcha(input, config, request),
    ).toMatchObject({ ok: false, status: 503 });
});

test("the ephemeral proof is excluded from saved extra fields and retry identity", () => {
  const lead = { email: "captcha@example.com", project: "Garage & ADU" };
  const first = parseWebsiteLead({ ...lead, turnstile_token: "first-proof" });
  const retry = parseWebsiteLead({ ...lead, turnstile_token: "new-proof" });
  expect(first).toEqual(retry);
  expect(first.otherSubmittedFields).toEqual({});
  expect(first.data).not.toHaveProperty("turnstile_token");
});
