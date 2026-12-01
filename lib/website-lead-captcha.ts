type CaptchaResult =
  { ok: true } | { ok: false; status: 400 | 503; message: string };

export interface WebsiteLeadCaptchaConfig {
  enabled?: string;
  secret?: string;
  deploymentEnvironment?: string;
  allowedHostnames?: string[];
  expectedAction?: string;
}

const unavailable: CaptchaResult = {
  ok: false,
  status: 503,
  message: "Security verification is unavailable. Please try again or call us.",
};
const invalid: CaptchaResult = {
  ok: false,
  status: 400,
  message: "Security verification failed or expired. Please try again.",
};

// Only the server calls Siteverify. Never persist or log tokens or secret keys.
export async function verifyWebsiteLeadCaptcha(
  input: { token: unknown; hostname?: string },
  config: WebsiteLeadCaptchaConfig,
  request: typeof fetch = fetch,
): Promise<CaptchaResult> {
  if (config.enabled !== "true") return { ok: true };
  const secret = config.secret?.trim();
  // Cloudflare's public test secrets must never enable production intake.
  if (
    !secret ||
    !config.allowedHostnames?.length ||
    (config.deploymentEnvironment === "production" &&
      /^[123]x0+AA$/.test(secret))
  )
    return unavailable;
  if (
    typeof input.token !== "string" ||
    !input.token.trim() ||
    input.token.length > 2048
  )
    return invalid;
  try {
    const response = await request(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret, response: input.token }),
        signal: AbortSignal.timeout(5_000),
        redirect: "error",
      },
    );
    if (!response.ok) return unavailable;
    const result: unknown = await response.json();
    if (!result || typeof result !== "object") return unavailable;
    const proof = result as Record<string, unknown>;
    if (proof.success !== true) {
      const codes = proof["error-codes"];
      if (
        Array.isArray(codes) &&
        codes.some((code) =>
          [
            "missing-input-secret",
            "invalid-input-secret",
            "internal-error",
          ].includes(code),
        )
      )
        return unavailable;
      return invalid;
    }
    // Bind the proof to this form and the submitting site's exact hostname.
    // CORS alone is not bot protection: an HTTP client can forge Origin.
    if (
      typeof proof.hostname !== "string" ||
      !config.allowedHostnames.includes(proof.hostname) ||
      (input.hostname !== undefined && proof.hostname !== input.hostname) ||
      proof.action !== (config.expectedAction || "lead_form")
    )
      return invalid;
    return { ok: true };
  } catch {
    return unavailable;
  }
}
