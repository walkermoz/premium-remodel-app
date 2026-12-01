import { verifyWebsiteLeadCaptcha } from "../website-lead-captcha";
import type { intakeCaptchaPolicies } from "./intake-captcha";

export async function verifyIntakeCaptchaPolicies(
  input: {
    organizationId: string;
    policies: ReturnType<typeof intakeCaptchaPolicies>;
    payload: Record<string, unknown>;
    origin?: string | null;
    deploymentEnvironment?: string;
  },
  dependencies: {
    secretValue: (organizationId: string, secretId: string) => Promise<string>;
    request?: typeof fetch;
  },
) {
  const checked = new Set<string>();
  for (const { policy } of input.policies) {
    if (!policy.enabled) continue;
    const signature = JSON.stringify([
      policy.secretId,
      policy.expectedAction,
      policy.tokenField,
      [...policy.allowedHostnames].sort(),
    ]);
    if (checked.has(signature)) continue;
    checked.add(signature);
    let hostname: string | undefined;
    if (input.origin) {
      try {
        hostname = new URL(input.origin).hostname;
      } catch {
        return {
          ok: false as const,
          status: 400,
          message: "Security verification origin is invalid.",
        };
      }
      if (!policy.allowedHostnames.includes(hostname))
        return {
          ok: false as const,
          status: 400,
          message: "Security verification origin is not allowed.",
        };
    }
    let secret: string;
    try {
      secret = await dependencies.secretValue(
        input.organizationId,
        policy.secretId,
      );
    } catch {
      return {
        ok: false as const,
        status: 503,
        message: "The workflow CAPTCHA connection is unavailable.",
      };
    }
    const result = await verifyWebsiteLeadCaptcha(
      { token: input.payload[policy.tokenField], hostname },
      {
        enabled: "true",
        secret,
        allowedHostnames: policy.allowedHostnames,
        expectedAction: policy.expectedAction,
        deploymentEnvironment: input.deploymentEnvironment,
      },
      dependencies.request,
    );
    if (!result.ok) return result;
  }
  return { ok: true as const };
}
