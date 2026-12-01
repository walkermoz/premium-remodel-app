import "server-only";
import { HttpError } from "../auth";
import { supabaseAdmin } from "../supabase/server";
import { isOriginalOrganization } from "../original-organization";
import { getBusinessConfigForOrganization } from "../business-config";
import {
  ensureSystemOrganizationSecret,
  organizationSecretValue,
} from "../organization-secrets";
import { verifyIntakeCaptchaPolicies } from "./intake-captcha-verification";
import { workflowDefinitionSchema } from "./schema";
import {
  intakeCaptchaPolicies,
  workflowIntakeCaptchaSchema,
  type IntakeCaptchaTriggerType,
} from "./intake-captcha";

async function publishedIntake(organizationId: string, workflowId?: string) {
  let query = supabaseAdmin()
    .from("remodel_workflows")
    .select("id,status,published_version_id")
    .eq("organization_id", organizationId);
  query = workflowId
    ? query.eq("id", workflowId)
    : query.eq("workflow_key", "website-lead-intake");
  const workflow = await query.maybeSingle();
  if (workflow.error) throw workflow.error;
  if (
    !workflow.data ||
    workflow.data.status !== "published" ||
    !workflow.data.published_version_id
  )
    throw new HttpError(
      409,
      "Publish the intake workflow before accepting submissions.",
    );
  const version = await supabaseAdmin()
    .from("remodel_workflow_versions")
    .select("id,graph,settings,layout")
    .eq("organization_id", organizationId)
    .eq("workflow_id", workflow.data.id)
    .eq("id", workflow.data.published_version_id)
    .eq("state", "published")
    .single();
  if (version.error) throw version.error;
  return {
    workflowId: workflow.data.id as string,
    definition: workflowDefinitionSchema.parse(version.data),
  };
}

// Compatibility import only: no other tenant can inherit deployment credentials.
// Once a trigger has explicit settings, its published policy is authoritative,
// including an administrator's deliberate choice to disable CAPTCHA.
export async function importLegacyIntakeCaptcha(
  organizationId: string,
  existing?: Awaited<ReturnType<typeof publishedIntake>>,
) {
  if (
    !isOriginalOrganization(organizationId) ||
    process.env.WEBSITE_LEAD_CAPTCHA_ENABLED !== "true"
  )
    return false;
  let current = existing;
  if (!current) {
    try {
      current = await publishedIntake(organizationId);
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) return false;
      throw error;
    }
  }
  const missing = current.definition.graph.nodes.some(
    (node) =>
      node.type === "trigger.websiteFormSubmitted" &&
      !("captcha" in node.config),
  );
  if (!missing) return false;
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret)
    throw new HttpError(
      503,
      "The existing CAPTCHA connection cannot be imported yet.",
    );
  const business = await getBusinessConfigForOrganization(organizationId);
  let host: string;
  try {
    host = new URL(business.profile.website).hostname;
  } catch {
    throw new HttpError(
      503,
      "Configure the business website before importing CAPTCHA.",
    );
  }
  const rootHost = host.replace(/^www\./, "");
  const secretId = await ensureSystemOrganizationSecret({
    organizationId,
    name: "WEBSITE_LEAD_TURNSTILE_SECRET",
    description:
      "Imported website CAPTCHA connection, managed by the intake workflow.",
    value: secret,
  });
  const policy = workflowIntakeCaptchaSchema.parse({
    enabled: true,
    secretId,
    allowedHostnames: [...new Set([host, rootHost, `www.${rootHost}`])],
    expectedAction: "lead_form",
    tokenField: "turnstile_token",
  });
  const result = await supabaseAdmin().rpc(
    "remodel_import_workflow_intake_captcha",
    {
      p_organization_id: organizationId,
      p_workflow_id: current.workflowId,
      p_policy: policy,
    },
  );
  if (result.error) throw result.error;
  // Another request may have imported or published while the RPC waited on its
  // lock. Always reload after attempting an import; never use our stale graph.
  return true;
}

export async function loadIntakeCaptcha(
  organizationId: string,
  triggerType: IntakeCaptchaTriggerType,
  workflowId?: string,
) {
  let current = await publishedIntake(organizationId, workflowId);
  if (
    !workflowId &&
    triggerType === "trigger.websiteFormSubmitted" &&
    (await importLegacyIntakeCaptcha(organizationId, current))
  ) {
    current = await publishedIntake(organizationId, workflowId);
    if (
      current.definition.graph.nodes.some(
        (node) => node.type === triggerType && !("captcha" in node.config),
      )
    )
      throw new HttpError(
        503,
        "The workflow CAPTCHA connection could not be imported.",
      );
  }
  const policies = intakeCaptchaPolicies(current.definition, triggerType);
  if (!policies.length)
    throw new HttpError(
      409,
      "The published workflow does not accept this intake trigger.",
    );
  return policies;
}

export async function verifyIntakeCaptcha(input: {
  organizationId: string;
  policies: ReturnType<typeof intakeCaptchaPolicies>;
  payload: Record<string, unknown>;
  origin?: string | null;
}) {
  const result = await verifyIntakeCaptchaPolicies(
    { ...input, deploymentEnvironment: process.env.VERCEL_ENV },
    {
      secretValue: organizationSecretValue,
    },
  );
  if (!result.ok) throw new HttpError(result.status, result.message);
}
