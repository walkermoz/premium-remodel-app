import { z } from "zod";
import type { WorkflowDefinition } from "./schema";

export const intakeCaptchaTriggerTypes = [
  "trigger.websiteFormSubmitted",
  "trigger.inboundWebhook",
] as const;
export type IntakeCaptchaTriggerType =
  (typeof intakeCaptchaTriggerTypes)[number];

const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .refine(
    (value) =>
      value
        .split(".")
        .every((label) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)),
    "Enter a hostname only, without a protocol, path, port, or wildcard.",
  );

export const workflowIntakeCaptchaSchema = z.discriminatedUnion("enabled", [
  z.object({
    enabled: z.literal(false),
    tokenField: z.preprocess(
      (value) =>
        typeof value === "string" &&
        /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(value) &&
        !["constructor", "prototype", "__proto__"].includes(value)
          ? value
          : undefined,
      z.string().optional(),
    ),
  }),
  z.object({
    enabled: z.literal(true),
    secretId: z.uuid(),
    allowedHostnames: z.preprocess(
      (value) =>
        Array.isArray(value)
          ? value.filter((item) => typeof item !== "string" || item.trim())
          : value,
      z.array(hostname).min(1).max(20),
    ),
    expectedAction: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,32}$/)
      .default("lead_form"),
    tokenField: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/)
      .refine(
        (value) => !["constructor", "prototype", "__proto__"].includes(value),
      )
      .default("turnstile_token"),
    siteKey: z.string().trim().max(100).optional(),
  }),
]);
export type WorkflowIntakeCaptcha = z.infer<typeof workflowIntakeCaptchaSchema>;

export function intakeCaptchaPolicies(
  definition: WorkflowDefinition,
  triggerType: IntakeCaptchaTriggerType,
) {
  return definition.graph.nodes
    .filter((node) => node.type === triggerType && node.kind === "trigger")
    .map((node) => ({
      nodeId: node.id,
      policy: workflowIntakeCaptchaSchema.parse(
        node.config.captcha === undefined
          ? { enabled: false }
          : node.config.captcha,
      ),
    }));
}

export function stripIntakeCaptchaTokens(
  payload: Record<string, unknown>,
  policies: ReturnType<typeof intakeCaptchaPolicies>,
) {
  const tokenFields = new Set([
    "turnstile_token",
    "cf-turnstile-response",
    ...policies.flatMap(({ policy }) =>
      policy.tokenField ? [policy.tokenField] : [],
    ),
  ]);
  return Object.fromEntries(
    Object.entries(payload).filter(([key]) => !tokenFields.has(key)),
  );
}
