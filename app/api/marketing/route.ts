import { z } from "zod";
import { apiError, checkOrigin, limitAttempts, requireUser } from "@/lib/auth";
import {
  approveAllGenerated,
  addIndividualRecipients,
  setMarketingEmailFormat,
  marketingRowSchema,
  createIndividualCampaign,
  generateNextIndividual,
  individualInputSchema,
  marketingSenderNameSchema,
  regenerateIndividualDelivery,
  retryIndividualGeneration,
  reviewIndividualDelivery,
  skipIndividualDelivery,
  updateIndividualCampaignBrief,
} from "@/lib/marketing-individual.server";
import {
  createCampaign,
  marketingOverview,
  previewMarketingEmail,
  sendNextCampaignEmail,
  setMarketingCampaignSender,
  subscribeContact,
  suppressContact,
} from "@/lib/marketing";
import { disconnectMarketingMailSender } from "@/lib/google-mail";
import { requireOrganizationCapability } from "@/lib/organization-permissions";
import { requireWorkspaceTabs } from "@/lib/workspace-tab-access-server";
import { INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT } from "@/lib/marketing-limits";

export const runtime = "nodejs";
export const maxDuration = 60;

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("setEmailFormat"),
    campaignId: z.uuid(),
    emailFormat: z.enum(["branded", "text"]),
  }),
  z.object({
    action: z.literal("addIndividualRecipients"),
    campaignId: z.uuid(),
    rows: z
      .array(marketingRowSchema)
      .min(1)
      .max(INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT),
  }),
  z.object({
    action: z.literal("subscribe"),
    contactId: z.uuid(),
    consentSource: z.string().trim().min(3).max(300),
  }),
  z.object({ action: z.literal("unsubscribe"), email: z.email() }),
  z.object({
    action: z.literal("setSender"),
    campaignId: z.uuid(),
    email: z.email().max(320),
  }),
  z.object({ action: z.literal("disconnectSender"), email: z.email() }),
  z.object({
    action: z.literal("preview"),
    campaignId: z.uuid(),
    deliveryId: z.uuid(),
    subject: z.string().max(160).optional(),
    body: z.string().max(4_000).optional(),
  }),
  z.object({
    action: z.literal("create"),
    subject: z.string().trim().min(1).max(180),
    body: z.string().trim().min(1).max(20_000),
    contactIds: z.array(z.uuid()).min(1).max(500),
  }),
  individualInputSchema.extend({ action: z.literal("createIndividual") }),
  z.object({
    action: z.literal("updateIndividualBrief"),
    campaignId: z.uuid(),
    brief: individualInputSchema.shape.brief,
    senderName: marketingSenderNameSchema.optional(),
  }),
  z.object({ action: z.literal("generateNext"), campaignId: z.uuid() }),
  z.object({
    action: z.literal("regenerateIndividual"),
    campaignId: z.uuid(),
    deliveryId: z.uuid(),
  }),
  z.object({
    action: z.literal("reviewIndividual"),
    campaignId: z.uuid(),
    deliveryId: z.uuid(),
    subject: z.string().trim().min(5).max(160),
    body: z.string().trim().min(30).max(4_000),
  }),
  z.object({ action: z.literal("approveAll"), campaignId: z.uuid() }),
  z.object({
    action: z.literal("retryGeneration"),
    campaignId: z.uuid(),
    deliveryId: z.uuid(),
  }),
  z.object({
    action: z.literal("skipIndividual"),
    campaignId: z.uuid(),
    deliveryId: z.uuid(),
  }),
  z.object({ action: z.literal("sendNext"), campaignId: z.uuid() }),
]);

export async function GET() {
  try {
    const user = await requireUser();
    await requireWorkspaceTabs(user, "Marketing");
    await requireOrganizationCapability(user, "marketing.manage");
    return Response.json(await marketingOverview(user), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireWorkspaceTabs(user, "Marketing");
    await requireOrganizationCapability(user, "marketing.manage");
    const input = actionSchema.parse(await request.json());
    if (input.action === "setEmailFormat") {
      await setMarketingEmailFormat(user, input.campaignId, input.emailFormat);
      return Response.json({ ok: true });
    }
    if (input.action === "addIndividualRecipients") {
      await limitAttempts(`marketing-add:${user.organizationId}`, 60);
      return Response.json(
        await addIndividualRecipients(user, input.campaignId, input.rows),
      );
    }
    if (input.action === "subscribe") {
      await subscribeContact(user, input.contactId, input.consentSource);
      return Response.json({ ok: true });
    }
    if (input.action === "unsubscribe") {
      await suppressContact(user, input.email);
      return Response.json({ ok: true });
    }
    if (input.action === "setSender") {
      await setMarketingCampaignSender(user, input.campaignId, input.email);
      return Response.json({ ok: true });
    }
    if (input.action === "disconnectSender") {
      await requireOrganizationCapability(user, "connections.manage");
      await disconnectMarketingMailSender(user, input.email);
      return Response.json({ ok: true });
    }
    if (input.action === "preview") {
      return Response.json(
        await previewMarketingEmail(
          user,
          input.campaignId,
          input.deliveryId,
          input.subject !== undefined && input.body !== undefined
            ? { subject: input.subject, body: input.body }
            : undefined,
        ),
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (input.action === "create") {
      const id = await createCampaign(user, input);
      return Response.json({ id }, { status: 201 });
    }
    if (input.action === "createIndividual") {
      return Response.json(await createIndividualCampaign(user, input), {
        status: 201,
      });
    }
    if (input.action === "updateIndividualBrief") {
      return Response.json(
        await updateIndividualCampaignBrief(
          user,
          input.campaignId,
          input.brief,
          input.senderName,
        ),
      );
    }
    if (input.action === "generateNext") {
      await limitAttempts(
        `marketing-generate:${user.organizationId}`,
        INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT + 100,
      );
      return Response.json(
        await generateNextIndividual(user, input.campaignId),
      );
    }
    if (input.action === "regenerateIndividual") {
      await limitAttempts(
        `marketing-generate:${user.organizationId}`,
        INDIVIDUAL_CAMPAIGN_RECIPIENT_LIMIT + 100,
      );
      return Response.json(
        await regenerateIndividualDelivery(
          user,
          input.campaignId,
          input.deliveryId,
        ),
      );
    }
    if (input.action === "reviewIndividual") {
      await reviewIndividualDelivery(
        user,
        input.campaignId,
        input.deliveryId,
        input,
      );
      return Response.json({ ok: true });
    }
    if (input.action === "approveAll") {
      await approveAllGenerated(user, input.campaignId);
      return Response.json({ ok: true });
    }
    if (input.action === "retryGeneration") {
      await retryIndividualGeneration(user, input.campaignId, input.deliveryId);
      return Response.json({ ok: true });
    }
    if (input.action === "skipIndividual") {
      await skipIndividualDelivery(user, input.campaignId, input.deliveryId);
      return Response.json({ ok: true });
    }
    return Response.json(
      await sendNextCampaignEmail(user, input.campaignId, request),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
